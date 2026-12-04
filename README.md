# F1 Feever

Gioco di corse a ruote scoperte per browser, con telecamera dall'alto a scorrimento. Scegli una delle 11 scuderie e uno dei 22 piloti della griglia 2026. Non servono account, download o controller.

**[Gioca a F1 Feever](https://pietrorosa77.github.io/f1-feever/)** · **[Torna a Pietro's Arcade](https://pietrorosa77.github.io/tank-arena/arcade/)**

## In pista

- **GP singolo:** 26 circuiti, 1, 3 o 5 giri, 21 avversari. Club, Sport e Pro cambiano il passo degli avversari e l'assistenza in curva.
- **Campionato:** 23 tappe in ordine di calendario, con punti ai primi dieci e spareggio per piazzamenti. Il browser salva i risultati dopo ogni GP; una gara interrotta riparte dalla griglia. Il pilota rimane lo stesso, l'assetto si può cambiare tra le tappe.
- **Assetto:** le Soft danno più aderenza ma si consumano prima delle Hard. Più ala migliora la tenuta a scapito della velocità; sospensioni rigide favoriscono l'asfalto, quelle morbide i cordoli. Prestazioni e distanze di gara sono arcade, non telemetria ufficiale.
- **Strategia:** prendi la scia sui rettilinei e frena prima delle curve. Fuoripista si sporcano le gomme; i contatti causano danni. Prenota la sosta prima dell'ingresso box a fine giro: il servizio automatico ripara la monoposto e monta gomme nuove della stessa mescola.

| Azione | Tastiera | Gamepad standard |
|---|---|---|
| Sterzo relativo al pilota | Frecce sinistra/destra o A/D | Stick sinistro o croce |
| Acceleratore | Freccia su o W | RT o A |
| Freno | Freccia giù, S o spazio | LT o B |
| Prenota/annulla i box | B | Y |
| Pausa | P o Esc | Start |

Su touch ci sono sterzo e pedali utilizzabili insieme. La visuale rimane orientata a nord. L'audio è spento all'avvio e si può attivare dal paddock o dalla pausa.

## Circuiti e scuderie

Il riferimento per la selezione delle tappe è il [calendario ufficiale 2026](https://www.formula1.com/en/racing/2026), verificato il 4 dicembre 2026. Comprende Barcellona e Madrid come GP separati e il GP del Bahrein disputato a Sepang. Sakhir, Jeddah e Imola, presenti nel [2025](https://www.formula1.com/en/racing/2025), rimangono disponibili nel GP singolo, **non** nel campionato 2026.

Ogni circuito ha una mappa, la lunghezza reale e i collegamenti alla scheda del GP e all'[atlante suggerito, The Apex Guide](https://f1-circuits.com/#circuits). Le piste giocabili usano le coordinate di [Tomislav Bacinger, revisione fissata](https://github.com/bacinger/f1-circuits/tree/fda4a2f74728fa033c81ba8d3b628966a4a095d2), non immagini dell'atlante. Le coordinate sono proiettate in metri, compresse e raccordate; la corsia box e gli scenari sono interpretazioni arcade. La [licenza MIT dei dati](./public/circuit-license.txt) è inclusa anche nel sito distribuito.

Piloti, numeri, scuderie, telai e motorizzazioni si riferiscono alla [griglia ufficiale](https://www.formula1.com/en/teams) alla stessa data, non a quella d'inizio stagione. I profili ufficiali sono raggiungibili dal garage. Monoposto e caschi sono illustrazioni originali, senza fotografie o loghi prelevati da Formula 1.

Ispirato alla visuale e alle scelte di gara di [Warm Up (1991)](https://it.wikipedia.org/wiki/Warm_Up_(videogioco)); non ne utilizza codice, grafica o audio. Gioco indipendente di Pietro Rosa, non affiliato a Formula 1, alle scuderie o ai piloti.

## Sviluppo

```sh
npm ci
npm run dev
npm test
npm run build
npm run preview
```

TypeScript, Vite e Canvas 2D; nessuna dipendenza runtime. Aprire `dist/index.html` funziona anche da disco. Al primo caricamento non vengono richiesti font, mappe, foto o dati a servizi esterni. Per rigenerare il dataset dalla fonte fissata, con Node e `curl` disponibili: `node scripts/import-circuits.mjs`.

La fisica avanza a passi fissi di 1/60 s; il rendering interpola con `requestAnimationFrame` e punta a 60 disegni al secondo anche su schermi a frequenza superiore. Scenari e vetture sono prerenderizzati e riutilizzati, il cruscotto si aggiorna separatamente. Il frame rate effettivo dipende dal dispositivo. La [workflow Pages](./.github/workflows/pages.yml) esegue test e build prima di pubblicare da `main`.
