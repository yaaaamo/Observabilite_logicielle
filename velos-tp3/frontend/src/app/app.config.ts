/**
 * Les fournisseurs de l'application.
 *
 * <ol>
 *   <li><b>la configuration</b> est un jeton injectable, pas une constante
 *       recopiée dans le code des fonctionnalités ;</li>
 *   <li><b>HttpClient</b> est fourni avec <code>withFetch()</code> : le
 *       transport est donc <code>fetch</code>, et non
 *       <code>XMLHttpRequest</code>.</li>
 * </ol>
 */
import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';

import { CONFIGURATION, configurationParDefaut } from './core/configuration';
import { TelemetryBootstrap } from './core/observability/telemetry-bootstrap';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    { provide: CONFIGURATION, useFactory: () => configurationParDefaut() },
    provideHttpClient(withFetch()),
    //  TP3 B3 : la télémétrie démarre AVANT le premier rendu, donc avant la
    //  première requête : aucune requête ne part sans être instrumentée.
    provideAppInitializer(() => inject(TelemetryBootstrap).demarrer()),
  ],
};
