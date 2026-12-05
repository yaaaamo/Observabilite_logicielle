package hai913i.tp3.locations.service;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.util.List;

import org.springframework.stereotype.Service;

import hai913i.tp3.locations.depot.LocationDepot;
import hai913i.tp3.locations.domaine.Location;
import hai913i.tp3.locations.domaine.Tarif;
import hai913i.tp3.locations.parc.MouvementDistant;
import hai913i.tp3.locations.parc.ParcDistant;
import hai913i.tp3.locations.parc.StationDistante;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.event.Level;

import hai913i.tp3.locations.parc.MouvementRefuse;
import hai913i.tp3.locations.parc.ParcIndisponible;
import hai913i.tp3.locations.parc.StationInconnue;

/**
 * Les règles de la location.
 *
 * <p>C'est la couche qui porte les décisions du métier :
 * qui a le droit de louer, quel vélo sort, combien coûte un trajet.
 * Elle s'appuie sur trois collaborateurs :
 * le registre des locations,
 * le parc (derrière un port, {@link ParcDistant})
 * et une horloge.</p>
 *
 * <p>Elle ignore qu'il existe un protocole HTTP.
 * Elle rend des objets du métier ou lève une faute du métier.</p>
 */
@Service
public class ServiceLocations {

    private static final Logger log = LoggerFactory.getLogger(ServiceLocations.class);

    private final LocationDepot depot;
    private final ParcDistant parc;
    private final Abonnes abonnes;
    private final Clock horloge;

    ServiceLocations(LocationDepot depot, ParcDistant parc, Abonnes abonnes, Clock horloge) {
        this.depot = depot;
        this.parc = parc;
        this.abonnes = abonnes;
        this.horloge = horloge;
    }

    /** Les stations, telles que le parc les décrit. */
    public List<StationDistante> stations() {
        return parc.stations();
    }

    public List<Location> locations() {
        return depot.toutes();
    }

    public Location location(String reference) {
        return depot.parReference(reference)
                .orElseThrow(() -> new LocationIntrouvable(reference));
    }

    /**
     * Ouvre une location.
     * Vérifie l'abonné, fait retirer un vélo par le parc,
     * et enregistre le départ.
     *
     * <p>Le mot de passe sert à {@link Abonnes#verifier} et s'arrête là.
     * De l'adresse, seul le domaine est conservé.</p>
     *
     * @throws AbonneRefuse l'abonné n'a pas été reconnu
     */

    public Location ouvrir(String codeStation, String courriel, String motDePasse) {
      try {
        String domaine = abonnes.verifier(courriel, motDePasse);
        MouvementDistant mouvement = parc.retirer(codeStation);
        Location location = depot.ouvrir(mouvement.identifiantVelo(), codeStation,
                horloge.instant(), domaine);
        log.atInfo()
                .setMessage("location.ouverte")
                .addKeyValue("location.reference", location.reference())
                .addKeyValue("station.code", codeStation)
                .addKeyValue("velo.id", location.identifiantVelo())
                .addKeyValue("abonne.domaine", domaine)
                .log();
        return location;
      } catch (RuntimeException faute) {
        journaliserRefus(codeStation, faute);
        throw faute;
      }
    }


    /**
     * Clôture une location.
     * Fait déposer le vélo par le parc,
     * puis calcule la durée et le montant.
     *
     * @throws LocationIntrouvable    la référence est inconnue
     * @throws LocationDejaCloturee   le vélo a déjà été rendu
     */
    public Location restituer(String reference, String codeStation) {
        Location location = location(reference);
        if (!location.enCours()) {
            throw new LocationDejaCloturee(reference);
        }
        parc.deposer(codeStation, location.identifiantVelo());
        Instant fin = horloge.instant();
        int duree = Tarif.dureeMinutes(location.debut(), fin);
        BigDecimal montant = Tarif.montant(duree);
        Location cloturee = depot.cloturer(reference, codeStation, fin, duree, montant);
        log.atInfo()
                .setMessage("location.cloturee")
                .addKeyValue("location.reference", reference)
                .addKeyValue("station.depart", cloturee.codeDepart())
                .addKeyValue("station.arrivee", codeStation)
                .addKeyValue("location.duree_minutes", duree)
                .addKeyValue("location.montant_eur", montant)
                .log();
        return cloturee;
    }

    /**
     * Établit le rapport d'exploitation d'une location.
     *
     * <p>Pour cela, il faut une donnée que seul le parc sait calculer,
     * mais la calculer prend du temps.
     * C'est l'opération dont l'exploitation se plaint.</p>
     *
     * @throws LocationIntrouvable la référence est inconnue
     */
    public Rapport rapport(String reference) {
        Location location = location(reference);
        int indice = parc.indiceRotation(location.codeDepart());
        int locationsDepuis = depot.comptePourDepart(location.codeDepart());
        return new Rapport(reference, location.codeDepart(), indice, locationsDepuis);
    }

    /**
     * Journalise l'échec d'une ouverture : à quelle étape, et à cause de qui.
     * WARN pour un refus du métier (le service continue) ;
     * ERROR quand le parc n'a pas répondu, avec l'exception en cause.
     */
    private static void journaliserRefus(String codeStation, RuntimeException faute) {
      String motif;
      String origine = "parc";
      Level niveau = Level.WARN;
      if (faute instanceof AbonneRefuse) {
        motif = "abonne_refuse";
        origine = "locations";
      } else if (faute instanceof StationInconnue) {
        motif = "station_inconnue";
      } else if (faute instanceof MouvementRefuse) {
        motif = "aucun_velo";
      } else if (faute instanceof ParcIndisponible && faute.getCause() != null) {
        motif = "parc_injoignable";
        niveau = Level.ERROR;
      } else if (faute instanceof ParcIndisponible) {
        motif = "parc_indisponible";
      } else {
        motif = "inattendu";
        origine = "locations";
        niveau = Level.ERROR;
      }
      var evenement = log.atLevel(niveau)
              .setMessage("location.refusee")
              .addKeyValue("station.code", codeStation)
              .addKeyValue("location.motif_refus", motif)
              .addKeyValue("location.origine_echec", origine);
      if ("parc".equals(origine)) {
        evenement = evenement.addKeyValue("detail", faute.getMessage());
      }
      if (niveau == Level.ERROR) {
        evenement = evenement.setCause(faute);
      }
      evenement.log();
    }
}