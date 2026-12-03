package org.ataqa.reader;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import android.util.AtomicFile;
import android.util.Base64;
import android.util.JsonReader;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.SequenceInputStream;
import java.io.StringReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.Enumeration;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.regex.Pattern;

public final class MainActivity extends Activity {
    private static final String LOCAL = "https://appassets.androidplatform.net";
    private static final String SITE = "https://ataqa.pages.dev";
    private static final String DATA_START = "<script id=\"dataset\" type=\"application/json\">";
    private static final int SAVE_PDF = 4;
    private static final int MICROPHONE = 5;
    // تختلف رموز العربية المتاحة باختلاف محرّك التعرّف المثبّت على الهاتف.
    private static final String[] ARABIC_LANGUAGES = { "ar-JO", "ar-SA", "ar", "ar-EG" };
    private static final int MAX_CATALOG = 32 * 1024 * 1024;
    private static final String POLICY = "default-src 'self'; script-src 'self' 'unsafe-inline'; "
            + "style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; "
            + "connect-src 'self' blob:; frame-src 'none'; object-src 'none'; base-uri 'none'";
    private final ExecutorService updates = Executors.newSingleThreadExecutor();
    private final Pattern answerRoute = Pattern.compile("/answer/(\\d+)/?");
    private WebView web;
    private AtomicFile catalog;
    private long lastAttempt;
    private byte[] pendingPdf;
    private Runnable unregisterSystemBack;
    private Map<Long, JSONObject> answerIndex;
    private JSONObject bundledRelated;
    private SpeechRecognizer recognizer;
    private int activeSpeech;
    private int pendingSpeech;
    private boolean requestingSpeechPermission;
    private int preferredArabic;
    private boolean speechStopping;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        catalog = new AtomicFile(new File(getFilesDir(), "answers.json"));
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(246, 240, 226));
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setJavaScriptCanOpenWindowsAutomatically(false);
        web.getSettings().setTextZoom(100);
        web.setWebChromeClient(new WebChromeClient());
        web.addJavascriptInterface(new ReaderActions(), "AtaqaAndroid");
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assetResponse(request.getUrl());
            }

            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!request.isForMainFrame()) return true;
                if (!isLocal(url)) {
                    openExternal(url);
                    return true;
                }
                if (isHostedDownload(url.getPath())) {
                    openExternal(Uri.parse(SITE + url.getEncodedPath()));
                    return true;
                }
                return false;
            }
        });
        web.setDownloadListener((url, agent, disposition, mime, size) -> {
            Uri selected = Uri.parse(url);
            if (isLocal(selected) && isHostedDownload(selected.getPath())) {
                selected = Uri.parse(SITE + selected.getEncodedPath());
            }
            openExternal(selected);
        });

        FrameLayout frame = new FrameLayout(this);
        frame.addView(web);
        frame.setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        setContentView(frame);
        web.loadUrl(LOCAL + "/");
        if (Build.VERSION.SDK_INT >= 33) {
            unregisterSystemBack = ModernBack.register(this, this::handleBack);
        }
    }

    private boolean isLocal(Uri url) {
        return "https".equals(url.getScheme()) && "appassets.androidplatform.net".equals(url.getAuthority());
    }

    private boolean isHostedDownload(String path) {
        return path != null && ("/Ajwibat-Al-Amir.pdf".equals(path) || path.startsWith("/books/files/")
                || path.startsWith("/downloads/"));
    }

    private WebResourceResponse assetResponse(Uri url) {
        if (!isLocal(url)) return missing();
        String path = url.getPath();
        if (path == null || path.contains("..") || path.contains("\\")) return missing();
        try {
            if ("/".equals(path) || "/index.html".equals(path)) {
                // تُقدّم واجهة الموقع المضمّنة، مع آخر بيانات مكتملة إن توفرت.
                InputStream data = openCatalog();
                Enumeration<InputStream> parts = Collections.enumeration(Arrays.asList(
                        getAssets().open("index-start.html"), data, getAssets().open("index-end.html")));
                return response("text/html", new SequenceInputStream(parts));
            }
            Matcher answer = answerRoute.matcher(path);
            if (answer.matches() && answer.group(1).length() <= 16) {
                byte[] data = readingRecord(Long.parseLong(answer.group(1)));
                return response("text/html", new SequenceInputStream(Collections.enumeration(Arrays.asList(
                        getAssets().open("reader-start.html"), new ByteArrayInputStream(data),
                        getAssets().open("reader-end.html")))));
            }
            String name = path.substring(1);
            if (path.endsWith("/")) name += "index.html";
            String mime;
            if (name.endsWith(".html")) mime = "text/html";
            else if (name.endsWith(".js")) mime = "text/javascript";
            else if (name.endsWith(".css")) mime = "text/css";
            else if (name.endsWith(".png")) mime = "image/png";
            else if (name.endsWith(".ttf")) mime = "font/ttf";
            else if (name.endsWith(".woff2")) mime = "font/woff2";
            else return missing();
            return response(mime, getAssets().open("web/" + name));
        } catch (Exception ignored) {
            return missing();
        }
    }

    private InputStream openCatalog() throws java.io.IOException {
        try { return catalog.openRead(); }
        catch (FileNotFoundException ignored) { return getAssets().open("answers.json"); }
    }

    // يُفهرَس الملف المحلي مرة واحدة لكل تحديث، وتُضمّن بيانات الجواب المطلوب فقط في القارئ.
    private synchronized byte[] readingRecord(long id) throws Exception {
        if (answerIndex == null) {
            Map<Long, JSONObject> index = new HashMap<>();
            try (InputStream stream = openCatalog()) {
                JSONArray records = new JSONArray(new String(readArchive(stream), StandardCharsets.UTF_8));
                for (int i = 0; i < records.length(); i++) {
                    JSONObject record = records.getJSONObject(i);
                    index.put(record.getLong("id"), record);
                }
            }
            answerIndex = index;
        }
        JSONObject stored = answerIndex.get(id);
        if (stored == null) return "{}".getBytes(StandardCharsets.UTF_8);
        JSONObject record = new JSONObject(stored.toString());
        JSONArray ids = record.optJSONArray("relatedIds");
        // قد تكون بيانات التحديث القديمة محفوظة من إصدار سبق إضافة مقترحات القراءة.
        if (ids == null) {
            if (bundledRelated == null) {
                try (InputStream stream = getAssets().open("related-answers.json")) {
                    bundledRelated = new JSONObject(new String(readArchive(stream), StandardCharsets.UTF_8));
                }
            }
            ids = bundledRelated.optJSONArray(Long.toString(id));
        }
        JSONArray related = new JSONArray();
        for (int i = 0; ids != null && i < Math.min(ids.length(), 3); i++) {
            JSONObject item = answerIndex.get(ids.optLong(i));
            if (item == null) continue;
            related.put(new JSONObject().put("id", item.getLong("id"))
                    .put("title", item.optString("displayTitle", item.getString("title"))));
        }
        record.put("related", related);
        // تُدرج البيانات في عنصر JSON، لذا نهرب أي محرف قد يبدأ وسم HTML.
        return record.toString().replace("<", "\\u003c").getBytes(StandardCharsets.UTF_8);
    }

    private synchronized void invalidateAnswerIndex() {
        answerIndex = null;
    }

    private WebResourceResponse response(String mime, InputStream data) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Content-Security-Policy", POLICY);
        headers.put("X-Content-Type-Options", "nosniff");
        return new WebResourceResponse(mime, mime.startsWith("text/") ? "UTF-8" : null,
                200, "OK", headers, data);
    }

    private WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", Collections.emptyMap(),
                new ByteArrayInputStream(new byte[0]));
    }

    private void openExternal(Uri url) {
        if (!"https".equals(url.getScheme()) && !"http".equals(url.getScheme())) return;
        try { startActivity(new Intent(Intent.ACTION_VIEW, url)); }
        catch (ActivityNotFoundException ignored) { toast("تعذّر فتح الرابط على هذا الجهاز."); }
    }

    @Override protected void onResume() {
        super.onResume();
        long now = android.os.SystemClock.elapsedRealtime();
        if (lastAttempt == 0 || now - lastAttempt > 300_000) {
            lastAttempt = now;
            updates.execute(this::updateAnswers);
        }
    }

    private void updateAnswers() {
        HttpURLConnection request = null;
        try {
            request = (HttpURLConnection) new URL(SITE + "/").openConnection();
            request.setInstanceFollowRedirects(false);
            request.setConnectTimeout(10_000);
            request.setReadTimeout(20_000);
            android.content.SharedPreferences state = getSharedPreferences("archive", MODE_PRIVATE);
            String etag = state.getString("etag", null);
            if (etag != null) request.setRequestProperty("If-None-Match", etag);
            if (request.getResponseCode() != 200) return;
            String html;
            try (InputStream input = request.getInputStream()) {
                html = new String(readArchive(input), StandardCharsets.UTF_8);
            }
            int marker = html.indexOf(DATA_START);
            if (marker < 0) return;
            int start = marker + DATA_START.length();
            int end = html.indexOf("</script>", start);
            if (end < start) return;
            String json = html.substring(start, end);
            if (json.indexOf('<') >= 0 || !validAnswers(json)) return;
            byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
            byte[] existing;
            try (InputStream current = catalog.getBaseFile().isFile()
                    ? catalog.openRead() : getAssets().open("answers.json")) {
                existing = readArchive(current);
            }
            if (!java.util.Arrays.equals(bytes, existing)) {
                java.io.FileOutputStream output = catalog.startWrite();
                try {
                    output.write(bytes);
                    catalog.finishWrite(output);
                    invalidateAnswerIndex();
                } catch (Exception error) {
                    catalog.failWrite(output);
                    throw error;
                }
                runOnUiThread(() -> {
                    if (!isFinishing()) web.evaluateJavascript(
                            "dispatchEvent(new Event('ataqa-catalog-updated'));", null);
                });
            }
            state.edit().putString("etag", request.getHeaderField("ETag")).apply();
        } catch (Exception ignored) {
            // فقد الاتصال لا يؤثر في النسخة المحلية.
        } finally {
            if (request != null) request.disconnect();
        }
    }

    private byte[] readArchive(InputStream input) throws java.io.IOException {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        byte[] buffer = new byte[32 * 1024];
        for (int length; (length = input.read(buffer)) >= 0;) {
            if (output.size() + length > MAX_CATALOG) throw new java.io.IOException("Archive limit");
            output.write(buffer, 0, length);
        }
        return output.toByteArray();
    }

    private boolean validAnswers(String json) throws Exception {
        int count = 0;
        try (JsonReader reader = new JsonReader(new StringReader(json))) {
            reader.beginArray();
            while (reader.hasNext()) {
                reader.beginObject();
                boolean title = false, body = false, identifier = false;
                while (reader.hasNext()) {
                    switch (reader.nextName()) {
                        case "id": identifier = reader.nextLong() > 0; break;
                        case "title": title = !reader.nextString().isEmpty(); break;
                        case "body": body = !reader.nextString().isEmpty(); break;
                        default: reader.skipValue();
                    }
                }
                if (!title || !body || !identifier) return false;
                reader.endObject();
                count++;
            }
            reader.endArray();
            return count > 0 && reader.peek() == android.util.JsonToken.END_DOCUMENT;
        }
    }

    private void toast(String text) {
        Toast.makeText(this, text, Toast.LENGTH_LONG).show();
    }

    // يبدأ التسجيل من ضغطة المستخدم، وتُعالج الأذونات والنتائج في خيط واجهة أندرويد.
    private void requestSpeech(int session) {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            startSpeech(session);
            return;
        }
        pendingSpeech = session;
        if (!requestingSpeechPermission) {
            requestingSpeechPermission = true;
            requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, MICROPHONE);
        }
    }

    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] grants) {
        super.onRequestPermissionsResult(request, permissions, grants);
        if (request != MICROPHONE) return;
        requestingSpeechPermission = false;
        int session = pendingSpeech;
        pendingSpeech = 0;
        if (session == 0) return;
        if (grants.length > 0 && grants[0] == PackageManager.PERMISSION_GRANTED) startSpeech(session);
        else voiceEvent(session, "error", "not-allowed");
    }

    private void startSpeech(int session) {
        startSpeech(session, preferredArabic, ARABIC_LANGUAGES.length);
    }

    private void startSpeech(int session, int language, int remaining) {
        releaseSpeech();
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            voiceEvent(session, "error", "service-not-allowed");
            return;
        }
        try {
            // تُستعمل خدمة النظام وتظهر نتائجها المرحلية في حقل البحث المحلي.
            SpeechRecognizer engine = SpeechRecognizer.createSpeechRecognizer(this);
            recognizer = engine;
            activeSpeech = session;
            speechStopping = false;
            engine.setRecognitionListener(new RecognitionListener() {
                private boolean deliveredText;

                private boolean isCurrent() {
                    return activeSpeech == session && recognizer == engine;
                }

                private void publish(Bundle results) {
                    if (!transcript(session, results)) return;
                    preferredArabic = language;
                    deliveredText = true;
                }

                @Override public void onReadyForSpeech(Bundle params) {
                    if (isCurrent()) voiceEvent(session, "start", "");
                }
                @Override public void onPartialResults(Bundle results) {
                    if (isCurrent()) publish(results);
                }
                @Override public void onResults(Bundle results) {
                    if (!isCurrent()) return;
                    publish(results);
                    releaseSpeech();
                    voiceEvent(session, "end", "");
                }
                @Override public void onError(int error) {
                    if (!isCurrent()) return;
                    // نجرب لغة عربية أخرى فقط إذا رفض المحرّك اللغة قبل استخراج أي نص.
                    boolean rejectedLanguage = error == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED
                            || error == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE;
                    if (rejectedLanguage && !deliveredText && !speechStopping && remaining > 1) {
                        voiceEvent(session, "retry", "");
                        startSpeech(session, (language + 1) % ARABIC_LANGUAGES.length, remaining - 1);
                        return;
                    }
                    releaseSpeech();
                    voiceEvent(session, "error", speechError(error));
                }
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float rms) {}
                @Override public void onBufferReceived(byte[] buffer) {}
                @Override public void onEndOfSpeech() {}
                @Override public void onEvent(int type, Bundle params) {}
            });
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                    .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    .putExtra(RecognizerIntent.EXTRA_LANGUAGE, ARABIC_LANGUAGES[language])
                    .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                    .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
            // يختار محرّك النظام طريقة المعالجة وفق اللغة والاتصال وحزم الصوت المتاحة.
            engine.startListening(intent);
        } catch (RuntimeException error) {
            releaseSpeech();
            voiceEvent(session, "error", "service-not-allowed");
        }
    }

    private boolean transcript(int session, Bundle results) {
        ArrayList<String> choices = results == null ? null
                : results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (choices == null || choices.isEmpty() || choices.get(0) == null) return false;
        String text = choices.get(0).trim();
        if (text.isEmpty()) return false;
        voiceEvent(session, "result", text.substring(0, Math.min(160, text.length())));
        return true;
    }

    private String speechError(int error) {
        switch (error) {
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: return "not-allowed";
            case SpeechRecognizer.ERROR_AUDIO: return "audio-capture";
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
            case SpeechRecognizer.ERROR_NO_MATCH: return "no-speech";
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT: return "network";
            case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED: return "language-not-supported";
            case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE: return "language-unavailable";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY: return "busy";
            default: return "service-not-allowed";
        }
    }

    private void voiceEvent(int session, String type, String value) {
        if (isFinishing() || isDestroyed() || web.getUrl() == null
                || !isLocal(Uri.parse(web.getUrl()))) return;
        JSONObject detail = new JSONObject();
        try { detail.put("session", session).put("type", type).put("value", value); }
        catch (org.json.JSONException error) { return; }
        web.evaluateJavascript("dispatchEvent(new CustomEvent('ataqa:voice', {detail:"
                + detail.toString() + "}));", null);
    }

    private void releaseSpeech() {
        activeSpeech = 0;
        if (recognizer == null) return;
        recognizer.destroy();
        recognizer = null;
    }

    @Override protected void onPause() {
        if (activeSpeech != 0) {
            int session = activeSpeech;
            releaseSpeech();
            voiceEvent(session, "end", "");
        }
        super.onPause();
    }

    public final class ReaderActions {
        @JavascriptInterface public void startVoice(int session) {
            if (session > 0) runOnUiThread(() -> requestSpeech(session));
        }

        @JavascriptInterface public void stopVoice(int session, boolean discard) {
            runOnUiThread(() -> {
                if (pendingSpeech == session) {
                    pendingSpeech = 0;
                    voiceEvent(session, "end", "");
                }
                if (activeSpeech != session) return;
                if (discard) releaseSpeech();
                else {
                    speechStopping = true;
                    recognizer.stopListening();
                }
            });
        }

        @JavascriptInterface public void openAppSettings() {
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.fromParts("package", getPackageName(), null)));
                } catch (ActivityNotFoundException ignored) {
                    toast("افتح إعدادات الهاتف ثم أذونات تطبيق أجوبة الأمير.");
                }
            });
        }

        @JavascriptInterface public void copyText(String text) {
            if (text == null || text.length() > 500_000) throw new IllegalArgumentException();
            runOnUiThread(() -> getSystemService(ClipboardManager.class)
                    .setPrimaryClip(ClipData.newPlainText("أجوبة الأمير", text)));
        }

        @JavascriptInterface public void share(String text) {
            if (text == null || text.length() > 10000) return;
            runOnUiThread(() -> startActivity(Intent.createChooser(
                    new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), "مشاركة الجواب")));
        }

        @JavascriptInterface public void savePdf(String name, String encoded) {
            if (encoded == null || encoded.length() > 12 * 1024 * 1024) return;
            try {
                byte[] pdf = Base64.decode(encoded, Base64.DEFAULT);
                if (pdf.length < 5 || !new String(pdf, 0, 5, StandardCharsets.US_ASCII).equals("%PDF-")) return;
                runOnUiThread(() -> {
                    pendingPdf = pdf;
                    Intent save = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                            .setType("application/pdf").putExtra(Intent.EXTRA_TITLE,
                                    name == null ? "AtaQA.pdf" : name.replaceAll("[/\\\\]", "-"));
                    try { startActivityForResult(save, SAVE_PDF); }
                    catch (ActivityNotFoundException ex) { pendingPdf = null; toast("تعذّر اختيار مكان حفظ الملف."); }
                });
            } catch (IllegalArgumentException ignored) {}
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != SAVE_PDF) return;
        byte[] pdf = pendingPdf;
        pendingPdf = null;
        if (result != RESULT_OK || data == null || pdf == null) return;
        updates.execute(() -> {
            try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                if (out == null) throw new Exception();
                out.write(pdf);
                runOnUiThread(() -> toast("تم حفظ ملف PDF."));
            } catch (Exception error) {
                runOnUiThread(() -> toast("تعذّر حفظ ملف PDF."));
            }
        });
    }

    private void handleBack() {
        web.evaluateJavascript("!window.dispatchEvent(new Event('ataqa:back', {cancelable: true}))",
                handled -> {
                    if (isFinishing() || "true".equals(handled)) return;
                    if (web.canGoBack()) web.goBack();
                    else finishAfterTransition();
                });
    }

    @Override public void onBackPressed() {
        handleBack();
    }

    // لا تُحمّل الأجهزة الأقدم واجهة زر الرجوع التي أضيفت في Android 13.
    private static final class ModernBack {
        static Runnable register(Activity activity, Runnable back) {
            OnBackInvokedDispatcher dispatcher = activity.getOnBackInvokedDispatcher();
            OnBackInvokedCallback callback = back::run;
            dispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback);
            return () -> dispatcher.unregisterOnBackInvokedCallback(callback);
        }
    }

    @Override protected void onDestroy() {
        if (unregisterSystemBack != null) unregisterSystemBack.run();
        pendingSpeech = 0;
        releaseSpeech();
        updates.shutdownNow();
        super.onDestroy();
    }
}
