package app.skies.weather;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.content.res.ColorStateList;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.*;
import java.util.*;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Asks which place a widget should show. */
public class PickPlaceActivity extends Activity {
    private int widget;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        widget = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, 0);
        setResult(RESULT_CANCELED, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widget));
        if (widget == 0) finish();
    }

    // Built on each return, so places added in the app a moment ago show up.
    @Override protected void onResume() {
        super.onResume();
        if (isFinishing()) return;
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(px(16), px(20), px(16), px(28));
        col.addView(text("Choose a place", 30, true, Color.WHITE), margins(6, 4));
        List<JSONObject> places = places();
        col.addView(text(places.isEmpty() ? "Add a place in Skies first, then come back here." : "This widget will show its weather and local time.", 15, false, 0xffc3cbda), margins(6, 14));
        for (JSONObject p : places) col.addView(row(p), margins(0, 8));
        if (places.isEmpty()) {
            Button b = new Button(this);
            b.setText("Open Skies"); b.setAllCaps(false); b.setTextSize(16);
            b.setOnClickListener(v -> startActivity(new Intent(this, MainActivity.class)));
            col.addView(b, margins(0, 0));
        }
        ScrollView s = new ScrollView(this);
        s.setFitsSystemWindows(true);
        s.setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, new int[] { 0xff1c2c50, 0xff0a0e17 }));
        s.addView(col);
        setContentView(s);
    }

    private List<JSONObject> places() {
        List<JSONObject> out = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        try {
            JSONArray a = new JSONArray(Widgets.prefs(this).getString("catalog", "[]"));
            for (int i = 0; i < a.length(); i++) if (seen.add(a.getJSONObject(i).getString("id"))) out.add(a.getJSONObject(i));
        } catch (JSONException ignored) { }
        return out;
    }

    private View row(JSONObject p) {
        LinearLayout r = new LinearLayout(this);
        r.setOrientation(LinearLayout.VERTICAL);
        r.setGravity(Gravity.CENTER_VERTICAL);
        r.setMinimumHeight(px(64));
        r.setPadding(px(18), px(10), px(18), px(10));
        GradientDrawable glass = new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, new int[] { 0x2effffff, 0x17ffffff });
        glass.setCornerRadius(px(22));
        glass.setStroke(Math.max(1, px(1) / 2), 0x52ffffff);
        r.setBackground(new RippleDrawable(ColorStateList.valueOf(0x40ffffff), glass, null));
        r.addView(text(p.optString("name"), 17, true, Color.WHITE));
        if (!p.optString("region").isEmpty()) r.addView(text(p.optString("region"), 14, false, 0xffc3cbda));
        r.setOnClickListener(v -> {
            Widgets.assign(this, widget, p.optString("id"));
            setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widget));
            finish();
        });
        return r;
    }

    private TextView text(String s, int sp, boolean bold, int color) {
        TextView t = new TextView(this);
        t.setText(s); t.setTextSize(sp); t.setTextColor(color); t.setMaxLines(3); t.setEllipsize(TextUtils.TruncateAt.END);
        if (bold) t.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        return t;
    }
    private LinearLayout.LayoutParams margins(int side, int bottom) { LinearLayout.LayoutParams l = new LinearLayout.LayoutParams(-1, -2); l.setMargins(px(side), 0, px(side), px(bottom)); return l; }
    private int px(int dp) { return Math.round(dp * getResources().getDisplayMetrics().density); }
}
