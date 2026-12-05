/**
 * TP3 B2/B3 — ce que l'application demande à la télémétrie, et rien de plus.
 *
 * <p>N'utilise que `@opentelemetry/api` (stable). Sans SDK démarré (dans les
 * tests par exemple), tout est no-op et l'application se comporte à
 * l'identique.</p>
 */
import { Injectable } from '@angular/core';
import { Attributes, context, Context, Span, SpanStatusCode, trace } from '@opentelemetry/api';

@Injectable({ providedIn: 'root' })
export class Observability {
  private readonly tracer = trace.getTracer('velos-frontend');

  /** Le span du geste en cours, et son contexte. */
  private span?: Span;
  private contexte?: Context;

  /**
   * Un span par GESTE de l'utilisateur (et non par requête HTTP : chaque
   * requête a déjà son span, créé par l'instrumentation de fetch, qui
   * devient l'enfant de celui-ci).
   *
   * @param travail reçoit le TraceId, tenu depuis le début du geste, pour
   *                que le journal du navigateur puisse le porter.
   */
  async geste<T>(
    nom: string,
    attributs: Attributes,
    travail: (traceId: string) => Promise<T>,
  ): Promise<T> {
    const span = this.tracer.startSpan(nom, { attributes: attributs });
    const contexte = trace.setSpan(context.active(), span);
    this.span = span;
    this.contexte = contexte;
    try {
      return await context.with(contexte, () => travail(span.spanContext().traceId));
    } finally {
      span.end();
      this.span = undefined;
      this.contexte = undefined;
    }
  }

  /**
   * Exécute `appel` dans le contexte du geste en cours.
   *
   * <p>Le gestionnaire de contexte du navigateur perd le contexte après un
   * `await` : sans cela, seule la PREMIÈRE requête d'un geste serait
   * rattachée à son span, et les suivantes (le rechargement après une
   * location) partiraient dans des traces orphelines.</p>
   */
  dansLeGeste<T>(appel: () => T): T {
    return this.contexte ? context.with(this.contexte, appel) : appel();
  }

  /** Marque le geste en cours comme échoué, avec sa catégorie. */
  echec(categorie: string, statut?: number): void {
    if (!this.span) {
      return;
    }
    this.span.setStatus({ code: SpanStatusCode.ERROR, message: categorie });
    this.span.setAttribute('geste.categorie_echec', categorie);
    if (statut !== undefined) {
      this.span.setAttribute('http.response.status_code', statut);
    }
  }
}
