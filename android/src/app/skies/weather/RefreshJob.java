package app.skies.weather;

import android.app.job.JobParameters;
import android.app.job.JobService;
import android.os.Handler;
import android.os.Looper;
import android.webkit.*;

/** Refreshes the widgets' forecasts by running the app's own weather code out of sight. */
public class RefreshJob extends JobService {
    private final Handler main = new Handler(Looper.getMainLooper());
    private WebView web;
    private JobParameters job;

    @Override public boolean onStartJob(JobParameters p) {
        job = p;
        try { web = new WebView(this); } catch (RuntimeException e) { return false; } // WebView is being updated
        Site.setUp(web);
        web.addJavascriptInterface(new Bridge(), "SkiesAndroid");
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest q) { return Site.serve(RefreshJob.this, q.getUrl()); }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { finish(true); return true; }
        });
        web.loadUrl(Site.URL + "widget.html");
        main.postDelayed(() -> finish(true), 90000);
        return true;
    }

    private class Bridge extends Site.Bridge {
        Bridge() { super(RefreshJob.this); }
        @JavascriptInterface public void refreshed() { main.post(() -> finish(false)); }
    }

    private void finish(boolean again) {
        if (web == null) return;
        close();
        jobFinished(job, again);
    }
    private void close() { main.removeCallbacksAndMessages(null); if (web != null) web.destroy(); web = null; }
    @Override public boolean onStopJob(JobParameters p) { close(); return true; }
}
