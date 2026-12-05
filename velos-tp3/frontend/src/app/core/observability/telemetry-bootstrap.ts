/**
 * TP3 B3 — LE SEUL fichier qui configure le SDK OpenTelemetry du navigateur.
 *
 * <p>L'instrumentation cliente du navigateur est EXPÉRIMENTALE (documentation
 * officielle d'OpenTelemetry) : noms de paquets et interfaces peuvent changer
 * d'une version à l'autre. Elle est donc isolée ici. Le reste de
 * l'application ne connaît que `Observability` (l'API, stable).</p>
 *
 * <p>Ce n'est pas un « agent » : l'application importe elle-même cette
 * bibliothèque et la démarre avant le premier rendu (voir app.config.ts).</p>
 */
import { inject, Injectable } from '@angular/core';
import { FetchInstrumentation } from '@opentelemetry/browser-instrumentation/experimental/fetch';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { registerInstrumentations } from '@opentelemetry/instrumentation';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace-base';
import { WebTracerProvider } from '@opentelemetry/sdk-trace-web';
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from '@opentelemetry/semantic-conventions';

import { CONFIGURATION } from '../configuration';

@Injectable({ providedIn: 'root' })
export class TelemetryBootstrap {
  private readonly configuration = inject(CONFIGURATION);
  private demarre = false;

  demarrer(): void {
    if (this.demarre) {
      return;
    }
    this.demarre = true;

    const fournisseur = new WebTracerProvider({
      resource: resourceFromAttributes({
        //  Un nom de service DISTINCT des deux services Java.
        [ATTR_SERVICE_NAME]: this.configuration.nomService,
        [ATTR_SERVICE_VERSION]: this.configuration.versionService,
      }),
      spanProcessors: [
        new BatchSpanProcessor(
          //  Vers le Collector, jamais directement vers Jaeger.
          new OTLPTraceExporter({ url: this.configuration.urlCollecteurOtlp }),
          { scheduledDelayMillis: 500 },
        ),
      ],
    });
    fournisseur.register();

    registerInstrumentations({
      tracerProvider: fournisseur,
      instrumentations: [
        new FetchInstrumentation({
          //  L'exportateur envoie ses lots par fetch : sans cette exclusion,
          //  chaque envoi produirait un span, qui déclencherait un envoi...
          ignoreUrls: [new RegExp('^' + this.configuration.urlCollecteurOtlp)],
          //  Sans cette liste, l'en-tête `traceparent` n'est PAS ajouté aux
          //  requêtes vers une AUTRE origine (4200 -> 8080) : le navigateur et
          //  le service produiraient deux traces indépendantes.
          propagateTraceHeaderCorsUrls: [new RegExp('^' + this.configuration.urlLocations)],
        }),
      ],
    });
  }
}
