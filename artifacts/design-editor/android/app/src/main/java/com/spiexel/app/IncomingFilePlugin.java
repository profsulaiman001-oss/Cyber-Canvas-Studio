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

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.SocketException;
import java.net.SocketTimeoutException;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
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

    /**
     * "Receive from PC": fetch a .spx from Spiexel desktop on the local network
     * and queue it like any "Open with" file. A raw socket is used so the app
     * does not have to enable cleartext HTTP, and only private addresses are
     * accepted, so this can never reach the internet.
     */
    @PluginMethod
    public void download(PluginCall call) {
        String host = call.getString("host", "");
        int port = call.getInt("port", 0);
        String token = call.getString("token", "");
        if (host == null || !host.matches("(10|192\\.168|169\\.254|172\\.(1[6-9]|2\\d|3[01]))(\\.\\d{1,3}){2,3}")
                || port < 1 || port > 65535 || token == null || !token.matches("[A-Za-z0-9_\\-]{4,64}")) {
            call.reject("That is not a local Spiexel address.");
            return;
        }
        worker.execute(() -> fetch(call, host, port, token));
    }

    /** "Send to PC": stream a .spx from the app cache to Spiexel desktop. */
    @PluginMethod
    public void upload(PluginCall call) {
        String host = call.getString("host", "");
        int port = call.getInt("port", 0);
        String token = call.getString("token", "");
        String name = call.getString("name", "phone-project.spx");
        String path = Uri.parse(call.getString("uri", "")).getPath();
        if (host == null || !host.matches("(10|192\\.168|169\\.254|172\\.(1[6-9]|2\\d|3[01]))(\\.\\d{1,3}){2,3}")
                || port < 1 || port > 65535 || token == null || !token.matches("[A-Za-z0-9_\\-]{4,64}") || path == null) {
            call.reject("That is not a local Spiexel address.");
            return;
        }
        worker.execute(() -> push(call, host, port, token, name, path));
    }

    private void push(PluginCall call, String host, int port, String token, String name, String path) {
        try (Socket socket = new Socket()) {
            File file = new File(path).getCanonicalFile();
            // Only files the app itself staged in its cache may leave the device.
            if (!file.getPath().startsWith(getContext().getCacheDir().getCanonicalPath() + File.separator)) {
                throw new IOException("That file could not be read.");
            }
            socket.connect(new InetSocketAddress(host, port), 8000);
            socket.setSoTimeout(30000);
            String head = "POST /upload.spx?token=" + token + " HTTP/1.0\r\nHost: " + host
                    + "\r\nContent-Type: application/octet-stream\r\nContent-Length: " + file.length()
                    + "\r\nX-Spiexel-Name: " + URLEncoder.encode(name, "UTF-8").replace("+", "%20")
                    + "\r\nConnection: close\r\n\r\n";
            OutputStream out = socket.getOutputStream();
            out.write(head.getBytes(StandardCharsets.US_ASCII));
            try (InputStream in = new FileInputStream(file)) {
                byte[] buffer = new byte[64 * 1024];
                int read;
                while ((read = in.read(buffer)) != -1) out.write(buffer, 0, read);
            }
            out.flush();
            String status = readLine(new BufferedInputStream(socket.getInputStream()));
            if (status.contains(" 403")) throw new IOException("That code is no longer valid. Start receiving again on the PC.");
            if (!status.contains(" 200")) throw new IOException("The PC did not accept the project.");
            call.resolve();
        } catch (Exception | OutOfMemoryError error) {
            boolean network = error instanceof SocketException || error instanceof SocketTimeoutException;
            String message = error instanceof IOException && !network ? error.getMessage() : null;
            call.reject(message != null ? message
                    : "Couldn’t reach the PC. Check that both devices are on the same Wi-Fi or hotspot and the PC is still waiting.");
        }
    }

    private void fetch(PluginCall call, String host, int port, String token) {
        String id = UUID.randomUUID().toString();
        File dir = new File(getContext().getCacheDir(), CACHE_DIR);
        File target = new File(dir, id + ".bin");
        try (Socket socket = new Socket()) {
            if (!dir.exists() && !dir.mkdirs()) throw new IOException("No space to receive the file.");
            socket.connect(new InetSocketAddress(host, port), 8000);
            socket.setSoTimeout(20000);
            String request = "GET /handoff.spx?token=" + token + " HTTP/1.0\r\nHost: " + host
                    + "\r\nConnection: close\r\n\r\n";
            socket.getOutputStream().write(request.getBytes(StandardCharsets.US_ASCII));

            InputStream in = new BufferedInputStream(socket.getInputStream());
            String status = readLine(in);
            if (status.contains(" 403")) throw new IOException("That code is no longer valid. Start sharing again on the PC.");
            if (!status.contains(" 200")) throw new IOException("The PC did not send a project.");

            long length = -1;
            String name = "project.spx";
            for (String line = readLine(in); !line.isEmpty(); line = readLine(in)) {
                int colon = line.indexOf(':');
                if (colon < 0) continue;
                String key = line.substring(0, colon).trim().toLowerCase(Locale.ROOT);
                String value = line.substring(colon + 1).trim();
                if (key.equals("content-length")) length = Long.parseLong(value);
                if (key.equals("x-spiexel-name")) name = URLDecoder.decode(value, "UTF-8");
            }
            if (length <= 0 || length > MAX_SPX_BYTES) throw new IOException("That project is too large to open.");

            try (OutputStream out = new FileOutputStream(target)) {
                byte[] buffer = new byte[64 * 1024];
                long total = 0;
                int read;
                while (total < length && (read = in.read(buffer, 0, (int) Math.min(buffer.length, length - total))) != -1) {
                    out.write(buffer, 0, read);
                    total += read;
                }
                if (total != length) throw new IOException("The transfer was interrupted. Try again.");
            }
            if (!isZip(target)) throw new IOException("The PC did not send a Spiexel project.");

            JSObject entry = new JSObject();
            entry.put("id", id);
            entry.put("kind", "spx");
            entry.put("name", name);
            entry.put("mimeType", "application/x-spiexel");
            entry.put("path", target.getAbsolutePath());
            synchronized (queue) {
                queue.add(entry);
            }
            call.resolve();
            notifyListeners("incoming", new JSObject(), true);
        } catch (Exception | OutOfMemoryError error) {
            target.delete();
            boolean network = error instanceof SocketException || error instanceof SocketTimeoutException;
            String message = error instanceof IOException && !network ? error.getMessage() : null;
            call.reject(message != null ? message
                    : "Couldn’t reach the PC. Check that both devices are on the same Wi-Fi or hotspot and sharing is still on.");
        }
    }

    private String readLine(InputStream in) throws IOException {
        StringBuilder line = new StringBuilder();
        for (int c = in.read(); c != '\n'; c = in.read()) {
            if (c == -1 || line.length() > 2048) throw new IOException("The PC sent an unreadable reply.");
            if (c != '\r') line.append((char) c);
        }
        return line.toString();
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
