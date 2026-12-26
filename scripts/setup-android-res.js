const fs = require('fs');
const path = require('path');

const resDir = path.join('android', 'app', 'src', 'main', 'res');
for (const d of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
  const mip = path.join(resDir, `mipmap-${d}`);
  fs.mkdirSync(mip, { recursive: true });
  fs.copyFileSync(path.join('android-assets', `ic_launcher_${d}.png`), path.join(mip, 'ic_launcher.png'));
  fs.copyFileSync(path.join('android-assets', `ic_launcher_${d}.png`), path.join(mip, 'ic_launcher_round.png'));
  fs.copyFileSync(path.join('android-assets', `ic_launcher_foreground_${d}.png`), path.join(mip, 'ic_launcher_foreground.png'));
}

const bgXml = path.join(resDir, 'values', 'ic_launcher_background.xml');
fs.writeFileSync(
  bgXml,
  '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#000000</color>\n</resources>\n'
);

const stylesPath = path.join(resDir, 'values', 'styles.xml');
if (fs.existsSync(stylesPath)) {
  let st = fs.readFileSync(stylesPath, 'utf8');
  st = st.replace(
    '</style>',
    '        <item name="android:statusBarColor">#000000</item>\n' +
    '        <item name="android:navigationBarColor">#000000</item>\n' +
    '        <item name="android:windowBackground">#000000</item>\n' +
    '    </style>'
  );
  fs.writeFileSync(stylesPath, st);
}

const mainActPath = path.join('android', 'app', 'src', 'main', 'java', 'com', 'codestitcher', 'strangerlink', 'MainActivity.java');
const javaSrc = `package com.codestitcher.strangerlink;

import android.graphics.Color;
import android.os.Bundle;
import android.view.Window;
import android.webkit.JavascriptInterface;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        applySystemBars(true);
        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().addJavascriptInterface(new Object() {
                @JavascriptInterface
                public void setTheme(final boolean isDark) {
                    runOnUiThread(() -> applySystemBars(isDark));
                }
            }, "AndroidSystemBars");
        }
    }

    private void applySystemBars(boolean isDark) {
        Window window = getWindow();
        int bgColor = isDark ? Color.BLACK : Color.WHITE;
        window.setStatusBarColor(bgColor);
        window.setNavigationBarColor(bgColor);
        WindowInsetsControllerCompat ctrl = WindowCompat.getInsetsController(window, window.getDecorView());
        if (ctrl != null) {
            ctrl.setAppearanceLightStatusBars(!isDark);
            ctrl.setAppearanceLightNavigationBars(!isDark);
        }
    }
}
`;
fs.writeFileSync(mainActPath, javaSrc);
console.log('Android resources and MainActivity updated.');
