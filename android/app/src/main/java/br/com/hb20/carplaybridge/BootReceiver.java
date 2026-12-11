package br.com.hb20.carplaybridge;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Abre o app quando o aparelho liga. */
public class BootReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) {
            return;
        }
        if (!MainActivity.startsOnBoot(context)) {
            return;
        }
        Intent launch = new Intent(context, MainActivity.class);
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            context.startActivity(launch);
        } catch (Exception ignored) {
            // Alguns aparelhos bloqueiam abrir tela em segundo plano.
        }
    }
}
