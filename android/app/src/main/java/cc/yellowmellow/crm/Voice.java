package cc.yellowmellow.crm;

import android.content.Context;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

import java.util.Locale;

/**
 * Leer en voz alta (D-137) con el motor de voz de Android. La WebView no tiene voz propia.
 * Una frase cada vez: contesta «done» al acabarla, «stopped» si se corta y «none» si el
 * móvil no tiene ningún motor de voz (GrapheneOS no trae ninguno de serie).
 */
final class Voice {
    interface Done {
        void result(String value);
    }

    private final Context context;
    private TextToSpeech tts;
    private boolean ready = false;
    private Done current;
    private int count = 0;

    Voice(Context context) {
        this.context = context.getApplicationContext();
    }

    /** Siempre desde el hilo principal. */
    void speak(String text, String lang, float rate, Done done) {
        finish("stopped");
        current = done;
        if (ready) {
            say(text, lang, rate);
            return;
        }
        if (tts != null) tts.shutdown();
        tts = new TextToSpeech(context, (status) -> {
            if (status != TextToSpeech.SUCCESS) {
                shutdown("none");
                return;
            }
            ready = true;
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override
                public void onStart(String id) {
                }

                @Override
                public void onDone(String id) {
                    ended(id, "done");
                }

                @Override
                public void onStop(String id, boolean interrupted) {
                    ended(id, "stopped");
                }

                @Override
                @SuppressWarnings("deprecation")
                public void onError(String id) {
                    ended(id, "none");
                }
            });
            if (current != null) say(text, lang, rate);
        });
    }

    private void say(String text, String lang, float rate) {
        Locale locale = lang.isEmpty() ? Locale.getDefault() : Locale.forLanguageTag(lang);
        if (tts.isLanguageAvailable(locale) >= TextToSpeech.LANG_AVAILABLE) tts.setLanguage(locale);
        tts.setSpeechRate(rate);
        int r = tts.speak(text, TextToSpeech.QUEUE_FLUSH, new Bundle(), String.valueOf(++count));
        if (r != TextToSpeech.SUCCESS) shutdown("none");
    }

    /** Llega desde el hilo del motor de voz; solo cuenta la última frase. */
    private synchronized void ended(String id, String value) {
        if (id.equals(String.valueOf(count))) finish(value);
    }

    private synchronized void finish(String value) {
        Done d = current;
        current = null;
        if (d != null) d.result(value);
    }

    void stop() {
        if (tts != null && ready) tts.stop();
        finish("stopped");
    }

    void shutdown(String value) {
        ready = false;
        if (tts != null) tts.shutdown();
        tts = null;
        finish(value);
    }
}
