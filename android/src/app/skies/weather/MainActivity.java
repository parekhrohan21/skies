package app.skies.weather;

import android.Manifest;
import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.FrameLayout;
import android.window.OnBackInvokedDispatcher;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/** Shows the bundled web app and connects it to the phone: back button, location, backup files, screen edges. */
public class MainActivity extends Activity {
    private static final String HOST = Site.HOST;
    private static final int LOCATION = 1, OPEN_FILE = 2, SAVE_FILE = 3;

    private FrameLayout root;
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private GeolocationPermissions.Callback geoCallback;
    private String geoOrigin, backupText;
    private volatile String openPlace;
    private float top, bottom;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (state == null) openPlace = placeIn(getIntent());
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(10, 14, 23));
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        else root.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        root.setOnApplyWindowInsetsListener((v, in) -> { applyInsets(in); return Build.VERSION.SDK_INT >= 30 ? WindowInsets.CONSUMED : in.consumeSystemWindowInsets(); });
        if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack);
        createWeb();
    }

    private void createWeb() {
        web = new WebView(this);
        web.setBackgroundColor(Color.TRANSPARENT);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        Site.setUp(web);
        web.addJavascriptInterface(new Bridge(), "SkiesAndroid");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        web.loadUrl(Site.URL + "index.html");
    }

    // ---- screen edges and keyboard ----

    @SuppressWarnings("deprecation")
    private void applyInsets(WindowInsets in) {
        int l, t, r, b, keyboard;
        if (Build.VERSION.SDK_INT >= 30) {
            Insets bars = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            l = bars.left; t = bars.top; r = bars.right; b = bars.bottom;
            keyboard = in.getInsets(WindowInsets.Type.ime()).bottom;
        } else {
            l = in.getSystemWindowInsetLeft(); t = in.getSystemWindowInsetTop(); r = in.getSystemWindowInsetRight(); b = in.getSystemWindowInsetBottom();
            keyboard = b > 150 * getResources().getDisplayMetrics().density ? b : 0;
        }
        root.setPadding(l, 0, r, keyboard);
        float d = getResources().getDisplayMetrics().density;
        top = t / d;
        bottom = keyboard > 0 ? 0 : b / d;
        sendInsets();
    }

    private void sendInsets() {
        if (web != null) web.evaluateJavascript("{const r=document.documentElement;if(r){r.style.setProperty('--top','" + top + "px');r.style.setProperty('--bottom','" + bottom + "px')}}", null);
    }

    // ---- back button ----

    private void goBack() {
        web.evaluateJavascript("window.skiesBack ? skiesBack() : false", handled -> { if (!"true".equals(handled)) moveTaskToBack(true); });
    }

    @Override public void onBackPressed() { goBack(); }

    // ---- bundled files ----

    private class Client extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest q) {
            return Site.serve(MainActivity.this, q.getUrl());
        }

        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest q) {
            if (HOST.equals(q.getUrl().getHost())) return false;
            if ("https".equals(q.getUrl().getScheme())) try { startActivity(new Intent(Intent.ACTION_VIEW, q.getUrl())); } catch (ActivityNotFoundException ignored) { }
            return true;
        }

        @Override public void onPageFinished(WebView v, String url) { sendInsets(); }

        // Android can kill the page to free memory. Start it again instead of crashing.
        @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            root.removeView(v); v.destroy(); createWeb();
            return true;
        }
    }

    // ---- opened from a widget ----

    private static String placeIn(Intent i) { return i != null && i.getData() != null && "skies".equals(i.getData().getScheme()) ? i.getData().getSchemeSpecificPart() : null; }

    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        String place = placeIn(i);
        if (place != null) web.evaluateJavascript("window.skiesOpen ? (skiesOpen(" + JSONObject.quote(place) + "), true) : false", ok -> { if (!"true".equals(ok)) openPlace = place; });
    }

    // ---- location and choosing a backup file ----

    private class Chrome extends WebChromeClient {
        @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
            if (!HOST.equals(Uri.parse(origin).getHost())) { cb.invoke(origin, false, false); return; }
            if (hasLocation()) { cb.invoke(origin, true, false); return; }
            geoOrigin = origin; geoCallback = cb;
            requestPermissions(new String[] { Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION }, LOCATION);
        }

        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = cb;
            // Many file apps don't label .json files correctly, so allow any type. The app checks the contents.
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
            try { startActivityForResult(i, OPEN_FILE); } catch (ActivityNotFoundException e) { fileCallback = null; return false; }
            return true;
        }
    }

    private boolean hasLocation() {
        return checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        if (code == LOCATION && geoCallback != null) { geoCallback.invoke(geoOrigin, hasLocation(), false); geoCallback = null; }
    }

    // ---- saving a backup file ----

    private class Bridge extends Site.Bridge {
        Bridge() { super(MainActivity.this); }
        /** The place whose widget started the app, once. */
        @JavascriptInterface public String takeOpen() { String p = openPlace; openPlace = null; return p; }
        @JavascriptInterface public String version() {
            try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (PackageManager.NameNotFoundException e) { return "?"; }
        }
        @JavascriptInterface public boolean addWidget(String kind) {
            Class<?> k = "tiny".equals(kind) ? WidgetTiny.class : "square".equals(kind) ? WidgetSquare.class : "strip".equals(kind) ? WidgetStrip.class : WidgetPanel.class;
            AppWidgetManager m = getSystemService(AppWidgetManager.class);
            return m.isRequestPinAppWidgetSupported() && m.requestPinAppWidget(new ComponentName(context, k), null, null);
        }
        @JavascriptInterface public void saveBackup(String name, String text) {
            runOnUiThread(() -> {
                backupText = text;
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json").putExtra(Intent.EXTRA_TITLE, name);
                try { startActivityForResult(i, SAVE_FILE); } catch (ActivityNotFoundException e) { toast("No app on this phone can save files."); }
            });
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (code == OPEN_FILE && fileCallback != null) { fileCallback.onReceiveValue(uri == null ? null : new Uri[] { uri }); fileCallback = null; }
        if (code == SAVE_FILE) {
            if (uri != null && backupText != null) try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) {
                out.write(backupText.getBytes(StandardCharsets.UTF_8));
                toast("Backup saved");
            } catch (IOException | RuntimeException e) { toast("Couldn’t save the backup. Try another folder."); }
            backupText = null;
        }
    }

    private void toast(String msg) { web.evaluateJavascript("window.skiesToast && skiesToast('" + msg + "')", null); }

    @Override protected void onPause() { super.onPause(); web.onPause(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); }
    @Override protected void onDestroy() { root.removeAllViews(); web.destroy(); super.onDestroy(); }
}
