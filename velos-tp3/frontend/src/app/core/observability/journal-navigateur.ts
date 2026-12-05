/**
 * Journal du navigateur : une ligne JSON par événement (A2).
 * Nom d'événement stable + champs typés. Jamais l'adresse ni le mot de passe.
 * Le trace_id sera ajouté à l'étape B4.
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
        console[niveau](JSON.stringify({
            horodatage: new Date().toISOString(),
            niveau: niveau.toUpperCase(),
            evenement,
            ...champs,
        }));
    }
}