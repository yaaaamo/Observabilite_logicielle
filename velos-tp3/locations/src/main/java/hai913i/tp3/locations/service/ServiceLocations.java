package hai913i.tp3.locations.service;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.util.List;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.event.Level;
import org.springframework.stereotype.Service;

import hai913i.tp3.locations.depot.LocationDepot;
import hai913i.tp3.locations.domaine.Location;
import hai913i.tp3.locations.domaine.Tarif;
import hai913i.tp3.locations.parc.MouvementDistant;
import hai913i.tp3.locations.parc.MouvementRefuse;
import hai913i.tp3.locations.parc.ParcDistant;
import hai913i.tp3.locations.parc.ParcIndisponible;
import hai913i.tp3.locations.parc.StationDistante;
import hai913i.tp3.locations.parc.StationInconnue;
import io.opentelemetry.api.GlobalOpenTelemetry;
import io.opentelemetry.api.common.AttributeKey;
import io.opentelemetry.api.common.Attributes;
import io.opentelemetry.api.metrics.LongCounter;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.api.trace.StatusCode;
import io.opentelemetry.api.trace.Tracer;
import io.opentelemetry.context.Scope;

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

    /*
     * Journalisation (étape A2, grille A1 lignes 5, 8 et 9).
     *
     * Seuls les jalons du métier sont journalisés ici, en journal STRUCTURÉ :
     * un nom d'événement stable et des champs typés (API fluide de SLF4J 2).
     * La requête HTTP, l'appel au parc et le SQL ne sont pas journalisés :
     * l'agent OpenTelemetry les décrit déjà dans ses spans.
     *
     * Ne sortent JAMAIS : le mot de passe, l'adresse complète, ni la demande
     * entière (un record dont le toString() contient le mot de passe).
     */
    private static final Logger log = LoggerFactory.getLogger(ServiceLocations.class);

    /*
     * Tracer de l'instrumentation MANUELLE (étape B2).
     * Obtenu par GlobalOpenTelemetry plutôt qu'injecté : le constructeur reste
     * inchangé, donc ServiceLocationsTest (sans Spring, sans agent) aussi.
     * Sans agent, ce tracer est un no-op et le service se comporte à l'identique.
     */
    private static final Tracer TRACER =
            GlobalOpenTelemetry.getTracer("hai913i.tp3.locations", "1.0.0");

    /*
     * TP3 D3 — une MÉTRIQUE : le nombre de tentatives d'ouverture, par issue.
     *
     * Question : sur une période, quelle part des tentatives d'ouverture
     * aboutit, et quand elles échouent, pour quel motif et à quelle station ?
     * Les journaux et les traces décrivent chaque tentative UNE à UNE ; pour
     * un taux ou une tendance, il faudrait les compter après coup. Un compteur
     * agrège à la source, et coûte la même chose qu'il y ait 10 ou 10 000
     * tentatives.
     *
     * Dimensions, toutes BORNÉES par construction :
     *   resultat      : ouverte | refusee                                  (2)
     *   motif         : aucun | abonne_refuse | station_inconnue | aucun_velo
     *                   | parc_indisponible | parc_injoignable | inattendu (7)
     *   station.code  : un des 6 codes RECONNUS par le parc, sinon
     *                   « non_verifiee »                                   (7)
     * Combinaisons réellement possibles : 22 séries au plus (voir le rapport).
     *
     * Jamais en dimension : location.reference, vélo, abonné, domaine.
     * Le code de station envoyé par le client n'est repris QUE si le parc l'a
     * reconnu : sinon, n'importe quel code inventé ouvrirait une série neuve.
     *
     * Sans agent (tests), le compteur est un no-op.
     */
    private static final LongCounter OUVERTURES =
            GlobalOpenTelemetry.getMeter("hai913i.tp3.locations")
                    .counterBuilder("locations.ouvertures")
                    .setDescription("Tentatives d'ouverture de location, par issue")
                    .setUnit("{ouverture}")
                    .build();
    private static final AttributeKey<String> RESULTAT = AttributeKey.stringKey("resultat");
    private static final AttributeKey<String> MOTIF = AttributeKey.stringKey("motif");
    private static final AttributeKey<String> STATION = AttributeKey.stringKey("station.code");
    private static final String STATION_NON_VERIFIEE = "non_verifiee";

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
        /*
         * TP3 B2 (grille A1, ligne 4) — span EXPLICITE, parce qu'il porte des
         * attributs du métier. L'agent ne voit que les bords (POST /locations,
         * l'appel au parc, le SQL) : il ignore qu'une location s'ouvre, et ne
         * marque jamais en erreur un 401 ou un 409 côté serveur.
         * courriel et motDePasse ne deviennent JAMAIS des attributs.
         */
        Span span = TRACER.spanBuilder("location.ouverture")
                .setAttribute("station.code", codeStation)
                .startSpan();
        try (Scope portee = span.makeCurrent()) {
            //  Le catch est À L'INTÉRIEUR de la portée : en Java, le catch
            //  d'un try-with-resources s'exécute APRÈS la fermeture de la
            //  ressource, et la ligne de journal d'échec sortirait alors sans
            //  trace_id ni span_id.
            try {
                String domaine = abonnes.verifier(courriel, motDePasse);
                span.addEvent("abonne.verifie");
                MouvementDistant mouvement = parc.retirer(codeStation);
                span.addEvent("velo.retire", Attributes.of(
                        AttributeKey.stringKey("velo.id"), mouvement.identifiantVelo()));
                Location location = depot.ouvrir(mouvement.identifiantVelo(), codeStation,
                                                 horloge.instant(), domaine);
                span.setAttribute("location.reference", location.reference());
                log.atInfo()
                   .setMessage("location.ouverte")
                   .addKeyValue("location.reference", location.reference())
                   .addKeyValue("station.code", codeStation)
                   .addKeyValue("velo.id", location.identifiantVelo())
                   .addKeyValue("abonne.domaine", domaine)
                   .log();
                //  Le parc a retiré un vélo : la station est donc reconnue.
                OUVERTURES.add(1, Attributes.of(
                        RESULTAT, "ouverte", MOTIF, "aucun", STATION, codeStation));
                return location;
            } catch (RuntimeException faute) {
                Refus refus = Refus.de(faute);
                span.setStatus(StatusCode.ERROR, refus.motif());
                span.recordException(faute);
                span.setAttribute("location.motif_refus", refus.motif());
                span.setAttribute("location.origine_echec", refus.origine());
                journaliserRefus(codeStation, faute, refus);
                OUVERTURES.add(1, Attributes.of(
                        RESULTAT, "refusee", MOTIF, refus.motif(),
                        STATION, stationReconnue(refus) ? codeStation : STATION_NON_VERIFIEE));
                throw faute;
            }
        } finally {
            span.end();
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
     * Ce que l'on sait d'un échec d'ouverture : son motif, qui en est la
     * cause, et le niveau de journal qui convient.
     *
     * <p>WARN pour un refus du métier : le service continue, la faute devient
     * une réponse 4xx ou 503 propre.
     * ERROR quand le parc n'a pas répondu du tout, ou pour l'inattendu.</p>
     */
    private record Refus(String motif, String origine, Level niveau) {

        static Refus de(RuntimeException faute) {
            if (faute instanceof AbonneRefuse) {
                return new Refus("abonne_refuse", "locations", Level.WARN);
            }
            if (faute instanceof StationInconnue) {
                return new Refus("station_inconnue", "parc", Level.WARN);
            }
            if (faute instanceof MouvementRefuse) {
                return new Refus("aucun_velo", "parc", Level.WARN);
            }
            if (faute instanceof ParcIndisponible && faute.getCause() != null) {
                return new Refus("parc_injoignable", "parc", Level.ERROR);
            }
            if (faute instanceof ParcIndisponible) {
                return new Refus("parc_indisponible", "parc", Level.WARN);
            }
            return new Refus("inattendu", "locations", Level.ERROR);
        }
    }

    /**
     * Vrai si le parc a REPONDU au sujet de cette station, et donc l'a reconnue :
     * il n'avait pas de vélo à donner, ou la station est hors service.
     * Faux si l'abonné a été refusé avant tout appel, si la station est inconnue,
     * ou si le parc n'a pas répondu (D3 : borne la dimension station.code).
     */
    private static boolean stationReconnue(Refus refus) {
        return "aucun_velo".equals(refus.motif()) || "parc_indisponible".equals(refus.motif());
    }

    /**
     * Journalise l'échec d'une ouverture (grille A1, ligne 5).
     *
     * <p>Le détail n'est repris que pour les fautes venant du parc : leurs
     * messages ne portent que des codes de station. En ERROR, l'exception est
     * passée en cause, car la pile d'appel est alors utile.</p>
     */
    private static void journaliserRefus(String codeStation, RuntimeException faute,
                                         Refus refus) {
        var evenement = log.atLevel(refus.niveau())
           .setMessage("location.refusee")
           .addKeyValue("station.code", codeStation)
           .addKeyValue("location.motif_refus", refus.motif())
           .addKeyValue("location.origine_echec", refus.origine());
        if ("parc".equals(refus.origine())) {
            evenement = evenement.addKeyValue("detail", faute.getMessage());
        }
        if (refus.niveau() == Level.ERROR) {
            evenement = evenement.setCause(faute);
        }
        evenement.log();
    }
}
