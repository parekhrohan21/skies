package app.skies.weather;

import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.*;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.SpannableString;
import android.text.style.TypefaceSpan;
import android.util.Base64;
import android.util.SizeF;
import android.view.View;
import android.widget.RemoteViews;
import java.util.*;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Draws the home screen widgets from forecasts the web code has saved here. All sizes share one design. */
class Widgets {
    static final Class<?>[] KINDS = { WidgetTiny.class, WidgetSquare.class, WidgetStrip.class, WidgetPanel.class };
    private static final int STALE = 45 * 60;

    static class Base extends AppWidgetProvider {
        @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { for (int id : ids) draw(c, m, id); refreshIfOld(c); }
        @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { draw(c, m, id); }
        @Override public void onDeleted(Context c, int[] ids) {
            SharedPreferences.Editor e = prefs(c).edit();
            for (int id : ids) e.remove("w" + id);
            e.commit();
            Set<String> used = inUse(c);
            e = prefs(c).edit();
            for (String k : prefs(c).getAll().keySet()) {
                if (k.startsWith("d:") && !used.contains(k.substring(2))) e.remove(k);
                if (k.startsWith("p:") && !used.contains(k.substring(2))) { e.remove(k); pictureFile(c, k.substring(2)).delete(); }
            }
            e.apply();
        }
    }

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("widgets", Context.MODE_PRIVATE); }
    static void saveCatalog(Context c, String json) { prefs(c).edit().putString("catalog", json).apply(); }
    static String placeOf(Context c, int id) { return prefs(c).getString("w" + id, null); }

    static void assign(Context c, int id, String place) {
        prefs(c).edit().putString("w" + id, place).commit();
        draw(c, AppWidgetManager.getInstance(c), id);
        refreshIfOld(c);
    }

    private static Set<String> inUse(Context c) {
        Set<String> s = new LinkedHashSet<>();
        for (int id : allIds(c)) if (placeOf(c, id) != null) s.add(placeOf(c, id));
        return s;
    }
    static String placesInUse(Context c) { return new JSONArray(inUse(c)).toString(); }

    private static List<Integer> allIds(Context c) {
        List<Integer> l = new ArrayList<>();
        for (Class<?> k : KINDS) for (int id : AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, k))) l.add(id);
        return l;
    }

    /** Empty json means the place was deleted from every list in the app. */
    static void saveForecast(Context c, String place, String json) {
        prefs(c).edit().putString("d:" + place, json).commit();
        for (int id : allIds(c)) if (place.equals(placeOf(c, id))) draw(c, AppWidgetManager.getInstance(c), id);
    }

    // ---------- landmark pictures: small grey photos the web code has already prepared ----------

    static String pictureName(Context c, String place) { return prefs(c).getString("p:" + place, "").replaceFirst("^[tw]", ""); }
    private static File pictureFile(Context c, String place) { return new File(c.getFilesDir(), "sight-" + Uri.encode(place)); }

    static void savePicture(Context c, String place, String name, String base64, boolean tall) {
        File f = pictureFile(c, place);
        if (name.isEmpty()) { f.delete(); prefs(c).edit().remove("p:" + place).commit(); }
        else {
            try (FileOutputStream out = new FileOutputStream(f)) { out.write(Base64.decode(base64, Base64.DEFAULT)); } catch (IOException | IllegalArgumentException e) { return; }
            prefs(c).edit().putString("p:" + place, (tall ? "t" : "w") + name).commit();
        }
        for (int id : allIds(c)) if (place.equals(placeOf(c, id))) draw(c, AppWidgetManager.getInstance(c), id);
    }

    static void refreshIfOld(Context c) {
        long now = System.currentTimeMillis() / 1000;
        for (String p : inUse(c)) {
            JSONObject d = forecast(c, p);
            if (d != null && d.length() == 0) continue;
            if (d == null || now - d.optLong("at") > STALE) {
                JobScheduler js = c.getSystemService(JobScheduler.class);
                if (js.getPendingJob(1) == null) js.schedule(new JobInfo.Builder(1, new ComponentName(c, RefreshJob.class)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setBackoffCriteria(60000, JobInfo.BACKOFF_POLICY_EXPONENTIAL).build());
                return;
            }
        }
    }

    private static JSONObject forecast(Context c, String place) {
        String s = prefs(c).getString("d:" + place, null);
        if (s == null) return null;
        try { return s.isEmpty() ? new JSONObject() : new JSONObject(s); } catch (JSONException e) { return null; }
    }

    // ---------- drawing ----------

    static void draw(Context c, AppWidgetManager m, int id) {
        Bundle o = m.getAppWidgetOptions(id);
        if (Build.VERSION.SDK_INT >= 31) {
            ArrayList<SizeF> sizes = o.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES);
            if (sizes != null && !sizes.isEmpty()) {
                Map<SizeF, RemoteViews> all = new LinkedHashMap<>();
                for (SizeF s : sizes) if (all.size() < 4 && s.getWidth() > 0 && s.getHeight() > 0) all.put(new SizeF(Math.max(1, s.getWidth() - 1.5f), Math.max(1, s.getHeight() - 1.5f)), build(c, id, s.getWidth(), s.getHeight())); // a hair smaller, or launcher rounding rejects the match
                if (!all.isEmpty()) { m.updateAppWidget(id, new RemoteViews(all)); return; }
            }
        }
        // Older phones report the portrait size as smallest width by largest height.
        m.updateAppWidget(id, build(c, id, Math.max(50, o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 110)), Math.max(50, o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 110))));
    }

    private static RemoteViews build(Context c, int id, float w, float h) {
        String place = placeOf(c, id);
        JSONObject d = place == null ? null : forecast(c, place);
        try {
            if (d != null && d.length() > 0) { RemoteViews v = weather(c, id, place, d, w, h); if (v != null) return v; }
        } catch (JSONException ignored) { }
        boolean pick = place == null || (d != null && d.length() == 0);
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.w_msg);
        v.setImageViewBitmap(R.id.sky, sky(c, w, h, new int[] { 0xff18233f, 0xff24345c, 0xff33476f }, false, null, false, false));
        v.setTextViewText(R.id.msg, pick ? "Choose a place" : d == null ? "Loading…" : "Open to refresh");
        v.setOnClickPendingIntent(android.R.id.background, pick ? pickIntent(c, id) : openIntent(c, place));
        return v;
    }

    private static RemoteViews weather(Context c, int id, String place, JSONObject d, float w, float h) throws JSONException {
        long now = System.currentTimeMillis() / 1000;
        JSONArray pts = d.getJSONArray("points");
        int i = 0;
        while (i + 1 < pts.length() && pts.getJSONObject(i + 1).getLong("t") <= now) i++;
        JSONObject a = pts.getJSONObject(i), b = i + 1 < pts.length() ? pts.getJSONObject(i + 1) : null;
        if (now - a.getLong("t") > 7200) return null; // the saved forecast has run out
        double temp = a.getDouble("temp");
        if (b != null) temp += (b.getDouble("temp") - temp) * Math.max(0, Math.min(1, (now - a.getLong("t")) / (double) (b.getLong("t") - a.getLong("t"))));

        boolean narrow = w < 110, tall = narrow && h >= 135, strip = !narrow && h < 125, square = !narrow && !strip && w < 215, panel = !narrow && !strip && !square;
        RemoteViews v = new RemoteViews(c.getPackageName(), tall ? R.layout.w_tall : narrow ? R.layout.w_tiny : strip ? R.layout.w_strip : square ? R.layout.w_square : R.layout.w_panel);
        JSONArray s = a.getJSONArray("sky");
        v.setImageViewBitmap(R.id.sky, sky(c, w, h, new int[] { Color.parseColor(s.getString(0)), Color.parseColor(s.getString(1)), Color.parseColor(s.getString(2)) }, a.getBoolean("stars"), place, a.optBoolean("dark"), d.optBoolean("material")));
        boolean material = d.optBoolean("material");
        String name = d.getString("name"), degrees = Math.round(temp) + "°", range = a.isNull("hi") ? "" : "H:" + Math.max(a.getInt("hi"), Math.round(temp)) + "°  L:" + Math.min(a.getInt("lo"), Math.round(temp)) + "°";
        v.setTextViewText(R.id.name, name);
        CharSequence big = degrees;
        if (material) { SpannableString s2 = new SpannableString(degrees); s2.setSpan(new TypefaceSpan("sans-serif"), 0, degrees.length(), 0); big = s2; }
        v.setTextViewText(R.id.temp, big);
        v.setImageViewResource(R.id.icon, icon(c, a));
        if (tall || !narrow) {
            boolean h24 = d.getBoolean("h24");
            v.setString(R.id.clock, "setTimeZone", d.getString("tz"));
            v.setCharSequence(R.id.clock, "setFormat12Hour", h24 ? "HH:mm" : "h:mm a");
            v.setCharSequence(R.id.clock, "setFormat24Hour", h24 ? "HH:mm" : "h:mm a");
        }
        boolean old = now - d.getLong("at") > 3 * 3600;
        if (!narrow) {
            v.setTextViewText(R.id.text, old ? "Saved " + (now - d.getLong("at")) / 3600 + "h ago" : a.getString("text"));
            v.setTextViewText(R.id.diff, a.getString("diff"));
        }
        if (!narrow) v.setTextViewText(R.id.range, range);
        if (strip) v.setViewVisibility(R.id.range, h < 92 ? View.GONE : View.VISIBLE);
        if (strip) v.setViewVisibility(R.id.diff, w < 205 ? View.GONE : View.VISIBLE);
        if (square) v.setViewVisibility(R.id.diff, w < 135 ? View.GONE : View.VISIBLE);
        if (square) v.setViewVisibility(R.id.range, h < 150 ? View.GONE : View.VISIBLE);
        if (panel || tall) {
            v.removeAllViews(R.id.hours);
            v.setInt(R.id.hours, "setBackgroundResource", material ? R.drawable.material_tray : R.drawable.glass_tray);
            int count = panel ? Math.min(8, (int) ((w - 36) / 40)) : Math.min(8, (int) ((h - 146) / 62)), step = panel && count <= 6 ? 2 : 1, first = b != null && b.getLong("t") - now < 1200 && i + 2 < pts.length() ? i + 2 : i + 1;
            v.setViewVisibility(R.id.hours, count < 1 ? View.GONE : View.VISIBLE);
            for (int k = 0; k < count && first + k * step < pts.length(); k++) {
                JSONObject p = pts.getJSONObject(first + k * step);
                RemoteViews hv = new RemoteViews(c.getPackageName(), panel ? R.layout.w_hour : R.layout.w_hour_row);
                hv.setTextViewText(R.id.h_time, p.getString("label"));
                hv.setImageViewResource(R.id.h_icon, icon(c, p));
                hv.setTextViewText(R.id.h_temp, Math.round(p.getDouble("temp")) + "°");
                v.addView(R.id.hours, hv);
            }
        }
        v.setContentDescription(android.R.id.background, name + ", " + degrees + ", " + a.getString("text") + ", " + range.replace("H:", "high ").replace("L:", "low ") + ", " + a.getString("diff"));
        v.setOnClickPendingIntent(android.R.id.background, openIntent(c, place));
        return v;
    }

    private static int icon(Context c, JSONObject p) throws JSONException {
        switch (p.getString("icon")) {
            case "clear_day": return R.drawable.wx_clear_day;
            case "clear_night": return R.drawable.wx_clear_night;
            case "partly_day": return R.drawable.wx_partly_day;
            case "partly_night": return R.drawable.wx_partly_night;
            case "fog": return R.drawable.wx_fog;
            case "drizzle": return R.drawable.wx_drizzle;
            case "rain": return R.drawable.wx_rain;
            case "heavy_rain": return R.drawable.wx_heavy_rain;
            case "sleet": return R.drawable.wx_sleet;
            case "snow": return R.drawable.wx_snow;
            case "showers_day": return R.drawable.wx_showers_day;
            case "showers_night": return R.drawable.wx_showers_night;
            case "storm": return R.drawable.wx_storm;
            default: return R.drawable.wx_cloudy;
        }
    }

    /** A pane of glass over the sky at that place: its colours, a soft sheen, and a lit rim. Material is one flat tone without them. */
    private static Bitmap sky(Context c, float wDp, float hDp, int[] cols, boolean stars, String place, boolean dark, boolean material) {
        float full = c.getResources().getDisplayMetrics().density, d = Math.min(full, (float) Math.sqrt(1100000 / (wDp * hDp)));
        int w = Math.max(1, Math.round(wDp * d)), h = Math.max(1, Math.round(hDp * d));
        float r = 24 * d;
        if (Build.VERSION.SDK_INT >= 31) r = c.getResources().getDimension(android.R.dimen.system_app_widget_background_radius) / full * d;
        r = Math.min(r, Math.min(w, h) / 2f);
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas g = new Canvas(bmp);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.DITHER_FLAG);
        RectF box = new RectF(0, 0, w, h);
        p.setShader(new LinearGradient(0, 0, w * 0.12f, h, cols, new float[] { 0, 0.55f, 1 }, Shader.TileMode.CLAMP));
        p.setAlpha(material ? 255 : 240);
        g.drawRoundRect(box, r, r, p);
        p.setAlpha(255);
        Path clip = new Path();
        clip.addRoundRect(box, r, r, Path.Direction.CW);
        g.save();
        g.clipPath(clip);
        if (stars) {
            Random rnd = new Random(7);
            p.setShader(null);
            for (int k = 0; k < Math.min(46, wDp * hDp / 700); k++) { p.setColor(Color.argb(50 + rnd.nextInt(110), 255, 255, 255)); g.drawCircle(rnd.nextFloat() * w, rnd.nextFloat() * h * 0.8f, (0.4f + rnd.nextFloat() * 0.5f) * d, p); }
            p.setColor(Color.BLACK);
        }
        if (place != null) landmark(c, g, place, dark, w, h, wDp >= 215 || hDp < 125 && wDp >= 110);
        if (material) { g.restore(); return bmp; }
        p.setShader(new RadialGradient(w * 0.85f, 0, Math.max(w, h) * 0.8f, 0x2effffff, 0x00ffffff, Shader.TileMode.CLAMP));
        g.drawRect(box, p);
        g.restore();
        float line = d;
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(line);
        p.setShader(new LinearGradient(0, 0, w, h, new int[] { 0xb0ffffff, 0x30ffffff, 0x18ffffff, 0x78ffffff }, new float[] { 0, 0.3f, 0.65f, 1 }, Shader.TileMode.CLAMP));
        g.drawRoundRect(new RectF(line / 2, line / 2, w - line / 2, h - line / 2), r - line / 2, r - line / 2, p);
        return bmp;
    }

    /**
     * The same tint as the app (see "Landmarks" in app.css). By day dark parts of the photo darken the sky, never lighten it.
     * By night bright parts add a glow of at most 11%. So the text always stays readable.
     */
    private static void landmark(Context c, Canvas g, String place, boolean dark, int w, int h, boolean fade) {
        String saved = prefs(c).getString("p:" + place, "");
        if (saved.isEmpty()) return;
        String path = pictureFile(c, place).getPath();
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(path, o);
        o.inJustDecodeBounds = false;
        for (o.inSampleSize = 1; o.outWidth / (o.inSampleSize * 2) >= w && o.outHeight / (o.inSampleSize * 2) >= h; ) o.inSampleSize *= 2;
        Bitmap photo = BitmapFactory.decodeFile(path, o);
        if (photo == null) return;
        // On wide widgets the landmark keeps to the right, away from the place's name.
        float left = fade ? w * 0.3f : 0, bw = w - left, k = Math.max(bw / photo.getWidth(), (float) h / photo.getHeight());
        Matrix m = new Matrix();
        m.setScale(k, k);
        m.postTranslate(left + (bw - photo.getWidth() * k) / 2, (h - photo.getHeight() * k) * (saved.startsWith("t") ? 0.12f : 0.5f));
        Paint p = new Paint(Paint.FILTER_BITMAP_FLAG | Paint.ANTI_ALIAS_FLAG);
        p.setColorFilter(new ColorMatrixColorFilter(dark
            ? new float[] { 0, 0, 0, 0, 255, 0, 0, 0, 0, 255, 0, 0, 0, 0, 255, 0.114f, 0, 0, 0, 0 }
            : new float[] { 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -0.456f, 0, 0, 0, 153 }));
        g.saveLayer(left, 0, w, h, null);
        g.drawBitmap(photo, m, p);
        if (fade) {
            Paint edge = new Paint();
            edge.setShader(new LinearGradient(left, 0, left + bw * 0.55f, 0, 0, 0xff000000, Shader.TileMode.CLAMP));
            edge.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.DST_IN));
            g.drawPaint(edge); // the whole layer, so no edge column is missed
        }
        g.restore();
        photo.recycle();
    }

    private static PendingIntent openIntent(Context c, String place) {
        // The address only makes each place's intent distinct. It never leaves the phone.
        Intent i = new Intent(c, MainActivity.class).setAction(Intent.ACTION_VIEW).setData(Uri.fromParts("skies", place, null)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    private static PendingIntent pickIntent(Context c, int id) {
        Intent i = new Intent(c, PickPlaceActivity.class).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(c, id, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
