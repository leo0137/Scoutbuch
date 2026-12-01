// Namen, die im Spielstand nicht stehen. Schlüssel sind die festen Datenbank-IDs des Spiels.
// Zugeordnet über Vereine, Spieler und bekannte Sieger, nicht aus Spieldateien kopiert.
(() => {
  const N = `5 Algerien|6 Angola|7 Benin|8 Botsuana|9 Burkina Faso|10 Burundi|11 Kamerun|12 Kap Verde|13 Zentralafrikanische Republik|14 Tschad|15 Dschibuti|16 Ägypten|17 Äquatorialguinea|18 Äthiopien|19 Gabun|20 Gambia|21 Ghana|22 Guinea|23 Guinea-Bissau|24 Elfenbeinküste|25 Kenia|26 Lesotho|27 Liberia|28 Libyen|29 Madagaskar|30 Malawi|31 Mali|32 Mauretanien|33 Mauritius|34 Marokko|35 Mosambik|36 Namibia|37 Niger|38 Nigeria|39 Ruanda|40 São Tomé und Príncipe|41 Senegal|42 Seychellen|43 Sierra Leone|44 Somalia|45 Südafrika|46 Sudan|47 Eswatini|48 Tansania|49 Kongo|50 Togo|51 Tunesien|52 Uganda|53 DR Kongo|54 Sambia|55 Simbabwe|106 Afghanistan|107 Bahrain|108 Bangladesch|109 Brunei|110 China|111 Hongkong|112 Indien|113 Indonesien|114 Iran|115 Irak|116 Japan|117 Jordanien|118 Kambodscha|119 Kasachstan|120 Kuwait|121 Kirgisistan|122 Laos|123 Libanon|124 Macau|125 Malaysia|126 Malediven|127 Myanmar|128 Nepal|129 Nordkorea|130 Oman|131 Pakistan|132 Katar|133 Saudi-Arabien|134 Singapur|135 Südkorea|136 Sri Lanka|137 Syrien|138 Taiwan|139 Tadschikistan|140 Thailand|141 Philippinen|142 Turkmenistan|143 Vereinigte Arabische Emirate|144 Usbekistan|145 Vietnam|146 Jemen|359 Antigua und Barbuda|360 Aruba|361 Barbados|362 Belize|363 Bermuda|364 Kanada|365 Kaimaninseln|366 Costa Rica|367 Kuba|368 Dominica|370 El Salvador|371 Grenada|373 Guatemala|374 Guyana|375 Haiti|376 Honduras|377 Jamaika|379 Mexiko|380 Curaçao|381 Nicaragua|382 Panama|383 Puerto Rico|384 St. Lucia|385 St. Kitts und Nevis|386 St. Vincent|387 Suriname|388 Bahamas|389 Trinidad und Tobago|390 USA|752 Albanien|753 Andorra|754 Armenien|755 Österreich|756 Aserbaidschan|757 Belgien|758 Belarus|759 Bosnien-Herzegowina|760 Bulgarien|761 Kroatien|762 Zypern|763 Tschechien|764 Dänemark|765 England|766 Estland|767 Färöer|768 Finnland|769 Frankreich|770 Georgien|771 Deutschland|772 Griechenland|773 Ungarn|774 Island|775 Israel|776 Italien|777 Lettland|778 Liechtenstein|779 Litauen|780 Luxemburg|781 Nordmazedonien|782 Malta|783 Moldau|784 Niederlande|785 Nordirland|786 Norwegen|787 Polen|788 Portugal|789 Irland|790 Rumänien|791 Russland|792 San Marino|793 Schottland|794 Slowakei|795 Slowenien|796 Spanien|797 Schweden|798 Schweiz|799 Türkei|800 Ukraine|801 Wales|802 Serbien|1435 Australien|1436 Cookinseln|1437 Fidschi|1438 Neuseeland|1439 Papua-Neuguinea|1440 Salomonen|1441 Tahiti|1442 Tonga|1443 Vanuatu|1444 Samoa|1649 Argentinien|1650 Bolivien|1651 Brasilien|1652 Chile|1653 Kolumbien|1654 Ecuador|1655 Paraguay|1656 Peru|1657 Uruguay|1658 Venezuela|1662 Palästina|129504 Amerikanisch-Samoa|129505 Mongolei|129508 Guam|129511 Eritrea|129514 Anguilla|129517 Britische Jungferninseln|129520 Montserrat|129523 Amerikanische Jungferninseln|129526 Turks- und Caicosinseln|129532 Neukaledonien|131012 Bhutan|142527 Dominikanische Republik|209002 Kiribati|214394 Gibraltar|214395 Bonaire|215446 Krim|217945 Kosovo|917496 Französisch-Guayana|917498 Guadeloupe|917502 Martinique|917506 Saint-Martin|917508 Sint Maarten|917510 Réunion|918740 Mayotte|918745 Wallis und Futuna|918748 Saint-Pierre und Miquelon|919586 Komoren|5626837 Osttimor|13100103 Sansibar|13113220 Südsudan|15064643 Mikronesien|23008660 Nördliche Marianen|23088616 Tuvalu|62002127 Montenegro|82082526 Saint-Barthélemy`;
  window.NATION_NAMES = Object.fromEntries(N.split("|").map((x) => [x.slice(0, x.indexOf(" ")), x.slice(x.indexOf(" ") + 1)]));

  // Ränge: 1 = große Titel, 2 = nationale Titel, 3 = weitere. Gruppe steht nach dem zweiten Semikolon.
  const C = `1301385;1;Nationen;Weltmeisterschaft
1301388;1;Nationen;Europameisterschaft
1301389;1;Nationen;Copa América
102414;1;Nationen;Asien-Cup
145509;2;Nationen;Gold Cup
90;1;Nationen;Nations League
1301387;2;Nationen;Olympische Spiele (Männer)
157097;2;Nationen;U21-Europameisterschaft
2000173539;1;Nationen;Weltmeisterschaft Frauen
2000183166;1;Nationen;Europameisterschaft Frauen
2000182363;1;Nationen;Olympische Spiele (Frauen)
2000315213;2;Nationen;Copa América Frauen
2000317033;2;Nationen;CONCACAF W Gold Cup
1301394;1;Europa;Champions League
1301396;1;Europa;Europa League
31051584;1;Europa;Conference League
1301397;1;Europa;UEFA Super Cup
2000179924;1;Europa;Champions League Frauen
2000319743;2;Europa;Europa Cup Frauen
121092;1;International;FIFA Klub-WM
2000321669;1;International;FIFA Interkontinental-Pokal
2000451466;2;International;FIFA Champions Cup Frauen
102415;1;International;Copa Libertadores
317567;1;International;Copa Sudamericana
102418;2;International;Recopa Sudamericana
2000337875;2;International;Copa Libertadores Frauen
127286;1;International;AFC Champions League Elite
2000317038;2;International;AFC Champions League Frauen
127299;1;International;CAF Champions League
12017574;2;International;CAF Confederation Cup
2000339254;2;International;CAF Champions League Frauen
51002641;1;International;CONCACAF Champions Cup
2000344945;2;International;CONCACAF Champions Cup Frauen
222987;3;International;Campeones Cup
22;1;Deutschland;Bundesliga
1301410;1;Deutschland;DFB-Pokal
92030194;1;Deutschland;Supercup
23;2;Deutschland;2. Bundesliga
35010926;2;Deutschland;3. Liga
2000148115;1;Deutschland;Frauen-Bundesliga
2000180099;1;Deutschland;DFB-Pokal Frauen
2000372929;2;Deutschland;Supercup Frauen
2000180116;3;Deutschland;2. Frauen-Bundesliga
11;1;England;Premier League
1301426;1;England;FA Cup
1301427;1;England;EFL Cup
1301428;2;England;Community Shield
12;2;England;Championship
13;3;England;League One
14;3;England;League Two
109201;3;England;National League
1301429;3;England;EFL Trophy
2000101095;1;England;Women's Super League
2000158691;1;England;Women's FA Cup
2000149343;2;England;Women's League Cup
67;1;Spanien;La Liga
1301422;1;Spanien;Copa del Rey
1301423;2;Spanien;Supercopa de España
68;2;Spanien;La Liga 2
2000167898;1;Spanien;Liga F
2000223316;1;Spanien;Copa de la Reina
2000252572;2;Spanien;Supercopa Frauen
32;1;Italien;Serie A
1301412;1;Italien;Coppa Italia
1301414;2;Italien;Supercoppa Italiana
33;2;Italien;Serie B
1301413;3;Italien;Coppa Italia Serie C
2000168606;1;Italien;Serie A Frauen
2000176647;2;Italien;Coppa Italia Frauen
2000341963;2;Italien;Supercoppa Frauen
16;1;Frankreich;Ligue 1
1301407;1;Frankreich;Coupe de France
109288;2;Frankreich;Trophée des Champions
17;2;Frankreich;Ligue 2
18;3;Frankreich;National
2000149107;1;Frankreich;Première Ligue Frauen
2000182298;2;Frankreich;Coupe de France Frauen
29;1;Niederlande;Eredivisie
1301411;1;Niederlande;KNVB-Pokal
120861;2;Niederlande;Johan Cruijff Schaal
30;2;Niederlande;Eerste Divisie
2000180030;2;Niederlande;Eredivisie Frauen
2000180113;3;Niederlande;KNVB-Pokal Frauen
60;1;Portugal;Liga Portugal
1301421;1;Portugal;Taça de Portugal
55006606;2;Portugal;Taça da Liga
115065;2;Portugal;Supertaça
61;2;Portugal;Liga Portugal 2
2000209806;2;Portugal;Liga BPI Frauen
cid0;1;Belgien;Pro League
1301404;1;Belgien;Belgischer Pokal
2;2;Belgien;Challenger Pro League
2000158675;3;Belgien;Super League Frauen
136543;1;Österreich;Bundesliga
136547;1;Österreich;ÖFB-Cup
136544;2;Österreich;2. Liga
137889;1;Schweiz;Super League
137892;1;Schweiz;Schweizer Cup
137890;2;Schweiz;Challenge League
2000177190;2;Schweiz;Women's Super League
45;1;Schottland;Premiership
1301430;1;Schottland;Scottish Cup
1301431;2;Schottland;Scottish League Cup
46;3;Schottland;Championship
130286;1;Türkei;Süper Lig
130284;1;Türkei;Türkischer Pokal
155007;2;Türkei;Türkischer Supercup
463479;3;Türkei;1. Lig
129650;1;Griechenland;Super League
129649;2;Griechenland;Griechischer Pokal
129558;1;Polen;Ekstraklasa
129562;2;Polen;Polnischer Pokal
130937;3;Polen;Polnischer Supercup
129559;3;Polen;I liga
131287;1;Tschechien;Chance Liga
136040;2;Tschechien;Tschechischer Pokal
131288;3;Tschechien;2. Liga
6;1;Dänemark;Superliga
1301406;2;Dänemark;Dänischer Pokal
7;3;Dänemark;1. Division
2000168609;3;Dänemark;Frauenliga
50;1;Schweden;Allsvenskan
1301424;2;Schweden;Svenska Cupen
52;3;Schweden;Superettan
2000138349;2;Schweden;Damallsvenskan
1300397;1;Norwegen;Eliteserien
1301419;2;Norwegen;Norwegischer Pokal
1300398;3;Norwegen;1. Division
2000148543;3;Norwegen;Toppserien
129120;2;Finnland;Veikkausliiga
7840132;2;Island;Besta deild
7840174;3;Island;Isländischer Pokal
129372;2;Irland;Premier Division
130486;1;Russland;Premjer-Liga
130694;3;Russland;Erste Liga
5314301;1;Ukraine;Premjer-Liha
5314307;2;Ukraine;Ukrainischer Pokal
129645;1;Kroatien;HNL
129648;2;Kroatien;Kroatischer Pokal
132321;1;Serbien;SuperLiga
136499;2;Serbien;Serbischer Pokal
7520391;1;Ungarn;NB I
7520395;2;Ungarn;Ungarischer Pokal
7540024;1;Rumänien;SuperLiga
7540084;2;Rumänien;Rumänischer Pokal
7500000;1;Bulgarien;Parva Liga
7500078;2;Bulgarien;Bulgarischer Pokal
7560276;1;Slowakei;Niké Liga
7560279;2;Slowakei;Slowakischer Pokal
7580000;1;Slowenien;PrvaLiga
7580014;2;Slowenien;Slowenischer Pokal
7860000;1;Israel;Ligat ha'Al
7860002;2;Israel;Israelischer Pokal
692430;1;Zypern;1. Division
59006943;2;Aserbaidschan;Premyer Liqası
59006196;2;Armenien;Premier League
59007527;2;Kasachstan;Premier League
59007607;2;Moldau;Super Liga
8401073;2;Bosnien-Herzegowina;Premijer Liga
8401070;2;Nordmazedonien;1. MFL
8350942;2;Albanien;Kategoria Superiore
89056580;2;Kosovo;Superliga
8403697;2;Lettland;Virslīga
7483354;2;Belarus;Wyschejschaja Liha
102423;1;Brasilien;Série A
102427;1;Brasilien;Copa do Brasil
19106793;2;Brasilien;Supercopa do Brasil
107191;3;Brasilien;Série B
107192;3;Brasilien;Série C
102426;3;Brasilien;Campeonato Paulista
102424;3;Brasilien;Campeonato Carioca
309682;3;Brasilien;Campeonato Mineiro
302205;3;Brasilien;Campeonato Gaúcho
74;1;Argentinien;Torneo Apertura
75;1;Argentinien;Torneo Clausura
14043892;1;Argentinien;Copa Argentina
14063636;2;Argentinien;Supercopa Argentina
2000298334;2;Argentinien;Trofeo de Campeones
223470;2;Argentinien;Copa de la Liga
76;2;Kolumbien;Apertura
157425;2;Kolumbien;Finalización
5512770;1;Uruguay;Primera División
5250792;1;Chile;Primera División
5251645;2;Chile;Copa Chile
80000566;2;Ecuador;Serie A
86000000;2;Bolivien;Primera División
86000001;2;Venezuela;Liga FUTVE
cid714;2;Peru;Liga 1
73;1;USA;MLS Cup
72000887;2;USA;Supporters' Shield
1301415;2;USA;US Open Cup
2000316564;1;USA;NWSL Championship
2000316949;2;USA;NWSL Shield
5666911;1;Mexiko;Liga MX
102428;1;Japan;J1 League
102429;2;Japan;Kaiserpokal
102430;2;Japan;J.League Cup
115424;3;Japan;J2 League
2000225855;2;Japan;WE League
136407;1;Südkorea;K League 1
136408;2;Südkorea;Korea Cup
130931;1;China;Super League
7920263;1;Saudi-Arabien;Pro League
7920317;2;Saudi-Arabien;Königspokal
7880000;2;Vereinigte Arabische Emirate;Pro League
5632126;2;Katar;Stars League
1018789;2;Iran;Persian Gulf Pro League
23038303;3;Irak;Stars League
5635278;3;Jordanien;Pro League
5624920;2;Thailand;Thai League 1
5624536;2;Malaysia;Super League
8550000;2;Vietnam;V.League 1
215363;1;Australien;A-League (Hauptrunde)
150995;1;Australien;A-League (Endspiel)
2000337714;2;Australien;A-League Frauen (Endspiel)
2000337713;3;Australien;A-League Frauen (Hauptrunde)
12015393;1;Ägypten;Premier League
12015446;2;Ägypten;Ägyptischer Pokal
12019395;1;Marokko;Botola Pro
12015290;2;Algerien;Ligue 1
12019164;2;Tunesien;Ligue 1
131234;1;Südafrika;Premiership
146958;2;Südafrika;Nedbank Cup`;
  window.COMP_NAMES = Object.fromEntries(C.split("\n").map((l) => { const [id, tier, group, name] = l.split(";"); return [id, { tier: +tier, group, name }]; }));
  // Awards: über bekannte Preisträger zugeordnet
  const A = `0;1;International;Ballon d'Or
3548;1;International;Ballon d'Or Féminin
2987;1;International;Kopa-Trophäe
3183;1;International;Jaschin-Trophäe
3880;1;International;Jaschin-Trophäe Frauen
3878;1;International;Kopa-Trophäe Frauen
1;1;International;FIFA The Best Spieler
3791;1;International;FIFA The Best Spielerin
1335;1;International;FIFA The Best Torhüter
3571;1;International;FIFA The Best Torhüterin
405;1;Europa;Goldener Schuh (bester Torjäger Europas)
2197;1;Europa;Golden Boy
2;2;International;World Soccer Spieler des Jahres
383;1;Europa;Champions League: Torschützenkönig
3354;1;Europa;Champions League: Spieler der Saison
3355;1;Europa;Champions League: Nachwuchsspieler
3672;1;Europa;Champions League Frauen: Spielerin der Saison
2996;1;Europa;Europa League: Torschützenkönig
1340;1;Europa;Europa League: Spieler der Saison
3348;2;Europa;Europa League: Nachwuchsspieler
2990;2;Europa;Conference League: Torschützenkönig
2988;2;Europa;Conference League: Spieler der Saison
3352;3;Europa;Conference League: Nachwuchsspieler
1461;2;Nationen;Nations League: Bester Spieler
374;1;Nationen;WM: Goldener Ball
138;1;Nationen;WM: Torschützenkönig
375;1;Nationen;WM: Bester Torhüter
2189;2;Nationen;WM: Bester Nachwuchsspieler
3709;1;Nationen;Frauen-WM: Goldener Ball
3705;1;Nationen;Frauen-WM: Torschützenkönigin
3707;2;Nationen;Frauen-WM: Beste Torhüterin
3708;2;Nationen;Frauen-WM: Beste Nachwuchsspielerin
686;2;Nationen;Asien-Cup: Bester Spieler
687;2;Nationen;Asien-Cup: Torschützenkönig
1546;1;International;Klub-WM: Goldener Ball
3828;2;International;Interkontinental-Pokal: Goldener Ball
50;1;Deutschland;Fußballer des Jahres
140;1;Deutschland;Torjägerkanone Bundesliga
3015;1;Deutschland;VDV-Spieler der Saison
3017;2;Deutschland;DFB-Pokal: Torschützenkönig
1175;2;Deutschland;Fritz-Walter-Medaille
3624;1;Deutschland;Fußballerin des Jahres
3623;1;Deutschland;Torschützenkönigin Frauen-Bundesliga
369;1;England;Golden Boot Premier League
415;1;England;Golden Glove Premier League
6;1;England;PFA Spieler des Jahres
7;2;England;PFA Nachwuchsspieler des Jahres
141;1;England;FWA Fußballer des Jahres
3825;2;England;Playmaker Premier League
3222;2;England;Englands Nationalspieler des Jahres
3503;1;England;Torschützenkönigin Women's Super League
3620;2;England;Golden Glove Women's Super League
3565;1;England;PFA Spielerin des Jahres
3566;2;England;PFA Nachwuchsspielerin des Jahres
77;1;Spanien;Pichichi-Trophäe (Torschützenkönig)
75;1;Spanien;Zamora-Trophäe (bester Torwart)
76;1;Spanien;La Liga: Spieler der Saison
607;2;Spanien;La Liga: Nachwuchsspieler
3588;1;Spanien;Torschützenkönigin Liga F
3589;2;Spanien;Zamora-Trophäe Frauen
206;1;Italien;Capocannoniere (Torschützenkönig)
2477;1;Italien;Serie A: Spieler der Saison
2473;2;Italien;Serie A: Bester Torwart
2474;2;Italien;Serie A: Bester Verteidiger
2472;2;Italien;Serie A: Bester Mittelfeldspieler
2475;2;Italien;Serie A: Bester Stürmer
2476;2;Italien;Serie A: Bester U23-Spieler
1151;1;Frankreich;Torschützenkönig Ligue 1
44;1;Frankreich;UNFP Spieler der Saison
1143;2;Frankreich;UNFP Nachwuchsspieler
1144;2;Frankreich;UNFP Torwart der Saison
2969;2;Frankreich;Marc-Vivien-Foé-Preis
3611;2;Frankreich;UNFP Spielerin der Saison
55;1;Niederlande;Torschützenkönig Eredivisie
73;1;Portugal;Torschützenkönig Liga Portugal
174;1;Portugal;Spieler des Jahres
34;1;Belgien;Goldener Schuh
366;1;Österreich;Torschützenkönig Bundesliga
2808;1;Türkei;Torschützenkönig Süper Lig
5;1;International;Afrikas Fußballer des Jahres
4;1;International;Südamerikas Fußballer des Jahres
681;1;International;Asiens Fußballer des Jahres
547;1;USA;MLS: Wertvollster Spieler`;
  window.AWARD_ORDER = A.split("\n").map((l) => +l.split(";")[0]);
  window.AWARD_NAMES = Object.fromEntries(A.split("\n").map((l) => { const [id, tier, group, name] = l.split(";"); return [id, { tier: +tier, group, name }]; }));

  // Nationalteams: feste Team-IDs je Kontinentblock (Position in der Nationenliste des Spiels).
  // Abgeglichen mit bekannten Finals (WM, EM, Copa, Asien-Cup). Frauen nur im geprüften Bereich.
  const OLD = { 449: "Tschechoslowakei", 450: "DDR", 454: "Sowjetunion", 455: "Deutschland (bis 1990)", 19701: "Jugoslawien", 3639: "Großbritannien" };
  window.nationalTeam = (team, nations) => {
    if (OLD[team]) return { name: OLD[team], w: false };
    const blocks = [[0, 50, 0], [51, 91, 33], [92, 120, 199], [126, 176, 489], [177, 186, 981], [187, 196, 1141]];
    for (const [a, b, c] of blocks) {
      const i = team - c;
      if (i >= a && i <= b) return { name: NATION_NAMES[nations[i]] || null, w: false };
    }
    const i = team - 25190;
    if (i >= 92 && i <= 196) return { name: NATION_NAMES[nations[i]] || null, w: true };
    if (i >= 0 && i < 92) return { name: null, w: true };
    return { name: null, w: false };
  };

  window.POS = [
    ["gk", "TW", "Torwart"], ["dr", "RV", "Rechtsverteidiger"], ["dc", "IV", "Innenverteidiger"], ["dl", "LV", "Linksverteidiger"],
    ["wbr", "RAV", "Rechter Außenverteidiger (offensiv)"], ["wbl", "LAV", "Linker Außenverteidiger (offensiv)"], ["dm", "DM", "Defensives Mittelfeld"],
    ["mr", "RM", "Rechtes Mittelfeld"], ["mc", "ZM", "Zentrales Mittelfeld"], ["ml", "LM", "Linkes Mittelfeld"],
    ["amr", "RA", "Rechtsaußen"], ["amc", "OM", "Offensives Mittelfeld"], ["aml", "LA", "Linksaußen"], ["stc", "ST", "Stürmer"],
  ];
  window.ATTR = {
    Technisch: { corners: "Ecken", crossing: "Flanken", dribbling: "Dribbling", finishing: "Abschluss", first_touch: "Ballannahme", free_kick_taking: "Freistöße", heading: "Kopfball", long_shots: "Weitschüsse", long_throws: "Weite Einwürfe", marking: "Deckung", passing: "Passen", penalty_taking: "Elfmeter", tackling: "Zweikampf", technique: "Technik" },
    Mental: { aggression: "Aggressivität", anticipation: "Antizipation", bravery: "Mut", composure: "Nervenstärke", concentration: "Konzentration", decisions: "Entscheidungen", determination: "Zielstrebigkeit", flair: "Flair", leadership: "Führung", off_the_ball: "Ohne Ball", positioning: "Stellungsspiel", teamwork: "Teamwork", vision: "Übersicht", work_rate: "Einsatz" },
    Körperlich: { acceleration: "Antritt", agility: "Beweglichkeit", balance: "Balance", jumping_reach: "Sprunghöhe", natural_fitness: "Grundfitness", pace: "Schnelligkeit", stamina: "Ausdauer", strength: "Kraft" },
    Torwart: { aerial_reach: "Hohe Bälle", command_of_area: "Strafraumbeherrschung", communication: "Kommunikation", eccentricity: "Exzentrik", handling: "Fangsicherheit", kicking: "Abschlag", one_on_ones: "Eins gegen eins", punching: "Fausten", reflexes: "Reflexe", rushing_out: "Herauslaufen", throwing: "Abwurf" },
    Verborgen: { consistency: "Konstanz", dirtiness: "Unfairness", important_matches: "Wichtige Spiele", injury_proneness: "Verletzungsanfälligkeit", versatility: "Vielseitigkeit" },
  };
  window.PERS = { adaptability: "Anpassung", ambition: "Ehrgeiz", loyalty: "Loyalität", pressure: "Druckresistenz", professionalism: "Professionalität", sportsmanship: "Fairness", temperament: "Temperament", controversy: "Streitbarkeit" };
  window.JOBS = { manager: "Cheftrainer", assistant_manager: "Co-Trainer", coach: "Trainer", goalkeeping_coach: "Torwarttrainer", fitness_coach: "Fitnesstrainer", set_piece_coach: "Standardtrainer", head_of_youth_development: "Leiter Nachwuchs", scout: "Scout", chief_scout: "Chefscout", recruitment_analyst: "Kaderanalyst", performance_analyst: "Spielanalyst", head_performance_analyst: "Leiter Spielanalyse", physio: "Physiotherapeut", head_physio: "Leiter Physiotherapie", doctor: "Arzt", chief_doctor: "Chefarzt", sports_scientist: "Sportwissenschaftler", head_of_sports_science: "Leiter Sportwissenschaft", director_of_football: "Sportdirektor", technical_director: "Technischer Direktor", loan_manager: "Leihmanager", director: "Vorstand", managing_director: "Geschäftsführer", chairperson: "Vorsitz", owner: "Eigentümer", president: "Präsident" };
  window.SATTR = { attacking: "Angriff", defending: "Verteidigung", possession: "Ballbesitz", technical: "Technik", tactical: "Taktik", set_pieces: "Standards", goalkeeping: "Torwart", fitness: "Fitness", working_with_youngsters: "Jugendarbeit", people_management: "Menschenführung", motivating: "Motivation", determination: "Zielstrebigkeit", authority: "Autorität", adaptability: "Anpassung", tactical_knowledge: "Taktikwissen", judging_player_ability: "Fähigkeit beurteilen", judging_player_potential: "Potenzial beurteilen", judging_staff_ability: "Mitarbeiter beurteilen", negotiating: "Verhandeln", analysing_data: "Datenanalyse", physiotherapy: "Physiotherapie", sports_science: "Sportwissenschaft" };
})();
