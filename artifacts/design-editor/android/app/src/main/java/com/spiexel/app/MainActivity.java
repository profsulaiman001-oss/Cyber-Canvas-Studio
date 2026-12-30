package com.spiexel.app;

import android.content.Intent;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // A restored activity still carries its original "open file" intent, which
        // was already imported. A genuinely new one arrives through onNewIntent.
        if (savedInstanceState != null) {
            setIntent(new Intent(Intent.ACTION_MAIN));
        }
        registerPlugin(IncomingFilePlugin.class);
        registerPlugin(LinkSocketPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
