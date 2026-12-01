// Rollen mit eigener Gewichtung: erste Liste zählt dreifach, zweite einfach. Nicht die Gewichtung des Spiels.
// foot: "in" = schwacher Fuß auf der Außenlinie (zieht nach innen), "out" = starker Fuß außen.
(() => {
  const r = (key, name, pos, main, side, foot) => ({ key, name, pos: pos.split(" "), main: main.split(" "), side: side.split(" "), foot: foot || "" });
  window.ROLES = [
    r("gk", "Torwart", "gk", "reflexes handling aerial_reach one_on_ones positioning", "command_of_area communication concentration agility anticipation decisions kicking"),
    r("gks", "Mitspielender Torwart", "gk", "reflexes one_on_ones rushing_out first_touch passing kicking", "handling aerial_reach positioning anticipation decisions composure acceleration command_of_area"),

    r("cb", "Innenverteidiger", "dc", "marking tackling positioning heading jumping_reach strength", "anticipation concentration decisions pace bravery composure"),
    r("cbb", "Ballspielender Innenverteidiger", "dc", "marking positioning tackling passing composure first_touch", "heading jumping_reach strength vision technique decisions anticipation pace"),
    r("cbn", "Kompromissloser Innenverteidiger", "dc", "marking tackling heading jumping_reach strength bravery", "aggression positioning concentration anticipation"),
    r("cbc", "Absichernder Innenverteidiger", "dc", "pace acceleration positioning anticipation concentration marking", "tackling decisions composure heading jumping_reach"),

    r("fb", "Außenverteidiger", "dr dl wbr wbl", "marking tackling positioning concentration stamina", "anticipation work_rate teamwork pace acceleration crossing decisions"),
    r("wb", "Offensiver Außenverteidiger", "dr dl wbr wbl", "crossing stamina work_rate pace acceleration tackling", "dribbling off_the_ball technique positioning marking first_touch teamwork"),
    r("fbi", "Einrückender Außenverteidiger", "dr dl wbr wbl", "passing first_touch tackling positioning decisions composure", "technique vision stamina teamwork anticipation acceleration marking"),

    r("dm", "Defensiver Mittelfeldspieler", "dm", "tackling positioning anticipation concentration marking", "decisions teamwork work_rate strength stamina passing first_touch composure"),
    r("dlp", "Tiefer Spielmacher", "dm mc", "passing vision first_touch technique composure decisions", "teamwork anticipation positioning balance off_the_ball"),
    r("bwm", "Balleroberer", "dm mc", "tackling work_rate stamina aggression anticipation", "marking positioning teamwork strength bravery pace agility"),
    r("b2b", "Box-to-Box-Spieler", "dm mc", "stamina work_rate off_the_ball passing tackling teamwork", "first_touch finishing long_shots decisions pace acceleration strength dribbling"),
    r("cm", "Zentraler Mittelfeldspieler", "mc", "passing first_touch decisions teamwork tackling", "technique vision work_rate stamina positioning anticipation composure"),
    r("mez", "Halbraumspieler", "mc", "off_the_ball dribbling technique passing acceleration first_touch", "vision work_rate stamina finishing long_shots flair decisions"),
    r("ap", "Vorgerückter Spielmacher", "mc amc", "passing vision technique first_touch decisions composure", "off_the_ball flair dribbling teamwork agility anticipation"),

    r("wm", "Äußerer Mittelfeldspieler", "mr ml", "work_rate stamina crossing passing teamwork tackling", "decisions first_touch positioning concentration pace dribbling", "out"),
    r("wg", "Flügelspieler", "mr ml amr aml", "pace acceleration dribbling crossing technique", "off_the_ball first_touch agility flair work_rate stamina", "out"),
    r("iw", "Inverser Flügelspieler", "mr ml amr aml", "dribbling acceleration technique passing first_touch", "pace agility vision crossing off_the_ball long_shots composure", "in"),
    r("if", "Einrückender Angreifer", "amr aml", "off_the_ball finishing dribbling acceleration pace", "first_touch technique composure agility anticipation long_shots", "in"),

    r("am", "Offensiver Mittelfeldspieler", "amc", "off_the_ball passing first_touch technique long_shots", "decisions vision finishing dribbling flair composure acceleration"),
    r("ss", "Hängende Spitze", "amc", "off_the_ball finishing anticipation composure acceleration", "first_touch dribbling pace work_rate decisions technique agility"),

    r("po", "Strafraumstürmer", "stc", "finishing off_the_ball anticipation composure acceleration", "first_touch pace heading decisions technique"),
    r("cf", "Mittelstürmer", "stc", "finishing off_the_ball first_touch composure strength heading", "anticipation technique decisions acceleration pace jumping_reach passing"),
    r("tm", "Zielspieler", "stc", "strength jumping_reach heading bravery balance", "finishing teamwork off_the_ball first_touch aggression composure"),
    r("chf", "Tiefenläufer", "stc", "pace acceleration off_the_ball finishing first_touch dribbling", "anticipation composure stamina work_rate technique agility"),
    r("pf", "Pressingstürmer", "stc", "work_rate stamina aggression acceleration finishing teamwork", "off_the_ball anticipation bravery pace strength first_touch"),
    r("f9", "Falsche Neun", "stc", "first_touch passing vision technique off_the_ball composure", "finishing dribbling decisions flair agility acceleration teamwork"),
  ];
  // Rolle, mit der eine Position beginnt, solange die Taktik nichts anderes sagt
  window.ROLE_OF = { gk: "gk", dc: "cb", dr: "fb", dl: "fb", wbr: "wb", wbl: "wb", dm: "dm", mc: "cm", mr: "wm", ml: "wm", amr: "wg", aml: "wg", amc: "am", stc: "cf" };
  // Rollennamen aus der Taktik im Spielstand
  window.ROLE_GAME = {
    "Goalkeeper": "gk", "Ball-Playing Goalkeeper": "gks", "Sweeper Keeper": "gks", "Centre-Back": "cb", "Ball-Playing Centre-Back": "cbb", "Advanced Centre-Back": "cbb", "No-Nonsense Centre-Back": "cbn",
    "Stopping Centre-Back": "cbn", "Covering Centre-Back": "cbc", "Full-Back": "fb", "Wing-Back": "wb", "Defensive Midfielder": "dm", "Pressing Defensive Midfielder": "bwm", "Pressing Central Midfielder": "bwm",
    "Deep-Lying Playmaker": "dlp", "Box-to-Box Midfielder": "b2b", "Central Midfielder": "cm", "Wide Midfielder": "wm", "Winger": "wg", "Tracking Winger": "wg", "Inverted Winger": "iw", "Inside Forward": "if",
    "Advanced Playmaker": "ap", "Attacking Midfielder": "am", "Tracking Attacking Midfielder": "am", "Centre Forward": "cf", "Channel Forward": "chf", "Poacher": "po",
  };
  // Entwicklung je Jahr, gemessen an denselben Spielern in drei Spielständen (August 2026, Juni 2027, November 2027):
  // bis zum Höhepunkt der Anteil der Lücke zum Potenzial, danach der Verlust an Fähigkeit.
  window.GROWTH = {
    field: { up: { 16: .25, 17: .23, 18: .21, 19: .165, 20: .148, 21: .124, 22: .124, 23: .138, 24: .091, 25: .07, 26: .03 }, down: { 27: .3, 28: .9, 29: 1.2, 30: 1.2, 31: 3.7, 32: 6.9, 33: 8.9, 34: 10, 35: 11, 36: 12 } },
    gk: { up: { 16: .2, 17: .18, 18: .16, 19: .13, 20: .11, 21: .106, 22: .14, 23: .165, 24: .155, 25: .125, 26: .07, 27: .07, 28: .06 }, down: { 29: 0, 30: .8, 31: .8, 32: 1.9, 33: 4, 34: 5.4, 35: 5.2, 36: 6.2, 37: 9, 38: 11 } },
  };
})();
