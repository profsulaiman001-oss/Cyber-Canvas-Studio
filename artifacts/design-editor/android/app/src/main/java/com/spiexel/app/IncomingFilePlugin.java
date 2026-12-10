package com.spiexel.app;

import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;

import androidx.core.content.IntentCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Receives "Open with" / "Share to" / "Edit in" intents. The content is copied
 * into the app cache straight away (the URI permission is temporary), queued,
 * and handed to the web app when it asks. Handles cold launch and re-entry.
 */
@CapacitorPlugin(name = "IncomingFile")
public class IncomingFilePlugin extends Plugin {

    private static final long MAX_SPX_BYTES = 512L * 1024 * 1024;
    private static final long MAX_IMAGE_BYTES = 80L * 1024 * 1024;
    private static final String CACHE_DIR = "incoming";
    /** Set on an intent once it has been read, so it is never imported twice. */
    private static final String EXTRA_HANDLED = "com.spiexel.app.INCOMING_HANDLED";

    private final List<JSObject> queue = new ArrayList<>();
    private final ExecutorService worker = Executors.newSingleThreadExecutor();

    @Override
    public void load() {
        // Runs before any copy is queued: drop files left over from an earlier run.
        File[] stale = new File(getContext().getCacheDir(), CACHE_DIR).listFiles();
        if (stale != null) {
            for (File file : stale) file.delete();
        }
        handle(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        handle(intent);
    }

    @Override
    protected void handleOnDestroy() {
        worker.shutdown();
    }

    @PluginMethod
    public void getPending(PluginCall call) {
        JSArray files = new JSArray();
        synchronized (queue) {
            for (JSObject file : queue) files.put(file);
            queue.clear();
        }
        JSObject result = new JSObject();
        result.put("files", files);
        call.resolve(result);
    }

    /** Delete a cached copy once the web app has read it. */
    @PluginMethod
    public void release(PluginCall call) {
        String id = call.getString("id", "");
        if (id != null && id.matches("[0-9a-f\\-]{36}")) {
            new File(new File(getContext().getCacheDir(), CACHE_DIR), id + ".bin").delete();
        }
        call.resolve();
    }

    @SuppressWarnings("deprecation")
    private void handle(Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        // Reopening from Recents replays the original intent: ignore it.
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        if (intent.getBooleanExtra(EXTRA_HANDLED, false)) return;

        final Uri uri;
        String action = intent.getAction();
        if (Intent.ACTION_SEND.equals(action)) {
            uri = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri.class);
        } else if (Intent.ACTION_VIEW.equals(action) || Intent.ACTION_EDIT.equals(action)) {
            uri = intent.getData();
        } else {
            return;
        }
        if (uri == null) return;
        String scheme = uri.getScheme();
        if (!ContentResolver.SCHEME_CONTENT.equals(scheme) && !ContentResolver.SCHEME_FILE.equals(scheme)) return;

        intent.putExtra(EXTRA_HANDLED, true);
        final String declaredType = intent.getType();
        worker.execute(() -> receive(uri, declaredType));
    }

    private void receive(Uri uri, String declaredType) {
        JSObject entry = new JSObject();
        String id = UUID.randomUUID().toString();
        File target = null;
        try {
            ContentResolver resolver = getContext().getContentResolver();
            rejectPrivateFile(uri);

            String name = displayName(resolver, uri);
            String mime = ContentResolver.SCHEME_CONTENT.equals(uri.getScheme()) ? resolver.getType(uri) : null;
            if (mime == null) mime = declaredType;
            if (mime == null) mime = "";

            String lower = name.toLowerCase(Locale.ROOT);
            boolean isSpx = lower.endsWith(".spx");
            boolean isImage = !isSpx && (mime.startsWith("image/") || lower.matches(".*\\.(png|jpe?g|webp|gif|bmp|heic|heif|avif)$"));

            File dir = new File(getContext().getCacheDir(), CACHE_DIR);
            if (!dir.exists() && !dir.mkdirs()) throw new IOException("No space to receive the file.");
            target = new File(dir, id + ".bin");
            copy(resolver, uri, target, isImage ? MAX_IMAGE_BYTES : MAX_SPX_BYTES);

            // Some providers hide the file name: a ZIP is then treated as a project
            // and validated by the .spx reader.
            if (!isSpx && !isImage) isSpx = isZip(target);
            if (!isSpx && !isImage) throw new IOException("Spiexel can only open .spx projects and images.");

            entry.put("id", id);
            entry.put("kind", isSpx ? "spx" : "image");
            entry.put("name", name);
            entry.put("mimeType", mime);
            entry.put("path", target.getAbsolutePath());
        } catch (Exception | OutOfMemoryError error) {
            if (target != null) target.delete();
            entry.put("id", id);
            entry.put("kind", "error");
            entry.put("name", "");
            String message = error instanceof IOException ? error.getMessage() : null;
            entry.put("error", message != null ? message : "That file could not be read.");
        }
        synchronized (queue) {
            queue.add(entry);
        }
        notifyListeners("incoming", new JSObject(), true);
    }

    /** A file:// URI from another app must not point back into our private storage. */
    private void rejectPrivateFile(Uri uri) throws IOException {
        if (!ContentResolver.SCHEME_FILE.equals(uri.getScheme())) return;
        String path = uri.getPath();
        if (path == null) throw new IOException("That file could not be read.");
        String canonical = new File(path).getCanonicalPath();
        String privateRoot = new File(getContext().getApplicationInfo().dataDir).getCanonicalPath();
        if (canonical.startsWith(privateRoot + File.separator)) throw new IOException("That file could not be read.");
    }

    private String displayName(ContentResolver resolver, Uri uri) {
        if (ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) {
            try (Cursor cursor = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
                if (cursor != null && cursor.moveToFirst() && !cursor.isNull(0)) return cursor.getString(0);
            } catch (Exception ignored) {
                // Fall back to the URI path below.
            }
        }
        String last = uri.getLastPathSegment();
        if (last == null) return "";
        return last.substring(last.lastIndexOf('/') + 1);
    }

    private void copy(ContentResolver resolver, Uri uri, File target, long limit) throws IOException {
        try (InputStream in = resolver.openInputStream(uri); OutputStream out = new FileOutputStream(target)) {
            if (in == null) throw new IOException("That file could not be read.");
            byte[] buffer = new byte[64 * 1024];
            long total = 0;
            int read;
            while ((read = in.read(buffer)) != -1) {
                total += read;
                if (total > limit) throw new IOException("That file is too large to open.");
                out.write(buffer, 0, read);
            }
        }
    }

    private boolean isZip(File file) throws IOException {
        try (InputStream in = new FileInputStream(file)) {
            return in.read() == 'P' && in.read() == 'K' && in.read() == 3 && in.read() == 4;
        }
    }
}
