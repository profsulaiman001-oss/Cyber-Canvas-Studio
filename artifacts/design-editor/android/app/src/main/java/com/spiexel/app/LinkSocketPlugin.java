package com.spiexel.app;

import android.util.Base64;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;

/** Minimal LAN-only WebSocket client for Spiexel Link (the https WebView cannot open ws://). */
@CapacitorPlugin(name = "LinkSocket")
public class LinkSocketPlugin extends Plugin {
    private final SecureRandom random = new SecureRandom();
    private volatile Socket socket;

    @PluginMethod
    public void haptic(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            getBridge().getWebView().performHapticFeedback(android.view.HapticFeedbackConstants.KEYBOARD_TAP);
            call.resolve();
        });
    }

    @PluginMethod
    public void open(PluginCall call) {
        String id = call.getString("id"), ip = call.getString("ip", ""), token = call.getString("token", "");
        int port = call.getInt("port", 47822);
        if (!ip.matches("(10\\.|192\\.168\\.|169\\.254\\.|172\\.(1[6-9]|2\\d|3[01])\\.)[0-9.]+") || !token.matches("[A-Za-z0-9]+")) {
            call.reject("Not a local Spiexel address");
            return;
        }
        shut();
        Socket s = new Socket();
        socket = s;
        new Thread(() -> read(s, id, ip, port, token)).start();
        call.resolve();
    }

    private void read(Socket s, String id, String ip, int port, String token) {
        int code = 1006;
        try {
            s.connect(new InetSocketAddress(ip, port), 4000);
            s.setSoTimeout(15000);
            byte[] key = new byte[16];
            random.nextBytes(key);
            s.getOutputStream().write(("GET /ws?token=" + token + " HTTP/1.1\r\nHost: " + ip + ":" + port
                + "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: "
                + Base64.encodeToString(key, Base64.NO_WRAP) + "\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
            DataInputStream in = new DataInputStream(new BufferedInputStream(s.getInputStream()));
            StringBuilder head = new StringBuilder();
            while (head.indexOf("\r\n\r\n") < 0 && head.length() < 4096) head.append((char) in.readUnsignedByte());
            if (!head.toString().startsWith("HTTP/1.1 101")) {
                code = 4401;
            } else {
                emit(s, id, "open", null, 0);
                while (true) {
                    int op = in.readUnsignedByte() & 0x0f;
                    long n = in.readUnsignedByte() & 0x7f;
                    if (n == 126) n = in.readUnsignedShort();
                    else if (n == 127) n = in.readLong();
                    if (n < 0 || n > 8 * 1024 * 1024) break;
                    byte[] data = new byte[(int) n];
                    in.readFully(data);
                    if (op == 8) {
                        if (n >= 2) code = ((data[0] & 0xff) << 8) | (data[1] & 0xff);
                        break;
                    }
                    if (op == 1) emit(s, id, "message", new String(data, StandardCharsets.UTF_8), 0);
                }
            }
        } catch (IOException ignored) {
            // Reported as a close below.
        }
        emit(s, id, "close", null, code);
        try { s.close(); } catch (IOException ignored) {}
    }

    private void emit(Socket s, String id, String type, String data, int code) {
        if (s != socket) return;
        JSObject event = new JSObject();
        event.put("id", id);
        event.put("type", type);
        event.put("data", data);
        event.put("code", code);
        notifyListeners("socket", event);
    }

    @PluginMethod
    public void send(PluginCall call) {
        Socket s = socket;
        byte[] data = call.getString("data", "").getBytes(StandardCharsets.UTF_8);
        if (s == null || data.length > 65535) { call.reject("Not sent"); return; }
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            out.write(0x81);
            if (data.length < 126) out.write(0x80 | data.length);
            else { out.write(0x80 | 126); out.write(data.length >> 8); out.write(data.length); }
            byte[] mask = new byte[4];
            random.nextBytes(mask);
            out.write(mask);
            for (int i = 0; i < data.length; i++) out.write(data[i] ^ mask[i % 4]);
            s.getOutputStream().write(out.toByteArray());
            call.resolve();
        } catch (IOException e) {
            call.reject("Not sent");
        }
    }

    @PluginMethod
    public void close(PluginCall call) {
        shut();
        call.resolve();
    }

    private void shut() {
        Socket s = socket;
        socket = null;
        if (s != null) try { s.close(); } catch (IOException ignored) {}
    }

    @Override
    protected void handleOnDestroy() {
        shut();
    }
}
