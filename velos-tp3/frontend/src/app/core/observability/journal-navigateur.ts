/**
 * Le journal du navigateur : une ligne JSON par événement, dans la console.
 *
 * <p>Même discipline que côté Java (étape A2) :
 * un nom d'événement STABLE et des champs typés, jamais une phrase.
 * Le niveau dit si l'utilisateur peut continuer (warn) ou non (error).</p>
 *
 * <p>Ce qui n'y entre jamais : l'adresse et le mot de passe que
 * `parc-api.ts` envoie au service. Seule la couche application journalise,
 * et elle ne les connaît pas.</p>
 *
 * <p>TP3 B4 : l'appelant passe `trace_id`, qu'il tient depuis le DÉBUT du
 * geste. Le contexte actif ne suffirait pas : une ligne est presque toujours
 * écrite après un `await`, quand le contexte du navigateur est déjà perdu.
 * Côté Java, l'agent fait ce travail seul (MDC) ; ici, il faut l'écrire.</p>
 */
import { Injectable } from '@angular/core';

export type Niveau = 'info' | 'warn' | 'error';

@Injectable({ providedIn: 'root' })
export class JournalNavigateur {
  info(evenement: string, champs: Record<string, unknown> = {}): void {
    this.ecrire('info', evenement, champs);
  }

  warn(evenement: string, champs: Record<string, unknown> = {}): void {
    this.ecrire('warn', evenement, champs);
  }

  error(evenement: string, champs: Record<string, unknown> = {}): void {
    this.ecrire('error', evenement, champs);
  }

  private ecrire(niveau: Niveau, evenement: string, champs: Record<string, unknown>): void {
    console[niveau](
      JSON.stringify({
        horodatage: new Date().toISOString(),
        niveau: niveau.toUpperCase(),
        evenement,
        ...champs,
      }),
    );
  }
}
