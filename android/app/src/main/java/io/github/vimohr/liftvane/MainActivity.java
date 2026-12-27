package io.github.vimohr.liftvane;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AndroidUpdatesPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
