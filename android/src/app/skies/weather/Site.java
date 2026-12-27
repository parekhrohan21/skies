package app.skies.weather;

import android.content.Context;
import android.net.Uri;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import java.io.IOException;
import java.util.Collections;

/** The bundled web app: serves its files on a private secure address, and lets it feed the widgets. */
class Site {
    // A reserved, never-resolving host. It gives the bundled files a secure origin with its own storage.
    static final String HOST = "appassets.androidplatform.net", URL = "https://" + HOST + "/";

    static void setUp(WebView web) {
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
    }

    static WebResourceResponse serve(Context c, Uri u) {
        if (!HOST.equals(u.getHost())) return null;
        String path = u.getPath() == null || u.getPath().equals("/") ? "/index.html" : u.getPath();
        try {
            return new WebResourceResponse(mime(path), path.endsWith(".png") ? null : "utf-8", 200, "OK", Collections.singletonMap("Cache-Control", "no-cache"), c.getAssets().open("www" + path));
        } catch (IOException e) {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", Collections.emptyMap(), null);
        }
    }

    private static String mime(String p) {
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js")) return "text/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        return "application/json";
    }

    /** What the web code can call. Only pages from this app are ever loaded with it. */
    static class Bridge {
        final Context context;
        Bridge(Context c) { context = c.getApplicationContext(); }
        @JavascriptInterface public void catalog(String json) { Widgets.saveCatalog(context, json); }
        @JavascriptInterface public String widgetPlaces() { return Widgets.placesInUse(context); }
        @JavascriptInterface public String pictureName(String id) { return Widgets.pictureName(context, id); }
        @JavascriptInterface public void picture(String id, String name, String base64, boolean tall) { Widgets.savePicture(context, id, name, base64, tall); }
        @JavascriptInterface public void publish(String id, String json) { Widgets.saveForecast(context, id, json); }
    }
}
