// Aberturas mais comuns: usadas para dar nome à partida e marcar lances teóricos.
const LIST = `
Abertura do Peão do Rei|e4
Defesa Siciliana|e4 c5
Siciliana: Najdorf|e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6
Siciliana: Dragão|e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6
Siciliana: Clássica|e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 Nc6
Siciliana: Scheveningen|e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 e6
Siciliana: Sveshnikov|e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5
Siciliana: Dragão Acelerado|e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6
Siciliana: Taimanov|e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6
Siciliana: Kan|e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6
Siciliana: Rossolimo|e4 c5 Nf3 Nc6 Bb5
Siciliana: Moscou|e4 c5 Nf3 d6 Bb5+
Siciliana: Alapin|e4 c5 c3
Siciliana: Fechada|e4 c5 Nc3 Nc6 g3
Siciliana: Gambito Smith-Morra|e4 c5 d4 cxd4 c3
Defesa Francesa|e4 e6
Francesa: Winawer|e4 e6 d4 d5 Nc3 Bb4
Francesa: Clássica|e4 e6 d4 d5 Nc3 Nf6
Francesa: Tarrasch|e4 e6 d4 d5 Nd2
Francesa: Avanço|e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3
Francesa: Trocas|e4 e6 d4 d5 exd5 exd5
Defesa Caro-Kann|e4 c6
Caro-Kann: Clássica|e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5
Caro-Kann: Avanço|e4 c6 d4 d5 e5 Bf5
Caro-Kann: Trocas|e4 c6 d4 d5 exd5 cxd5
Defesa Escandinava|e4 d5
Escandinava: Linha Principal|e4 d5 exd5 Qxd5 Nc3 Qa5
Escandinava: Moderna|e4 d5 exd5 Nf6
Defesa Pirc|e4 d6 d4 Nf6 Nc3 g6
Defesa Moderna|e4 g6
Defesa Alekhine|e4 Nf6 e5 Nd5
Abertura Aberta|e4 e5
Abertura do Cavalo do Rei|e4 e5 Nf3
Ruy López|e4 e5 Nf3 Nc6 Bb5
Ruy López: Morphy|e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O
Ruy López: Fechada|e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O
Ruy López: Berlinense|e4 e5 Nf3 Nc6 Bb5 Nf6
Ruy López: Trocas|e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6
Abertura Italiana|e4 e5 Nf3 Nc6 Bc4
Italiana: Giuoco Piano|e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6
Italiana: Giuoco Pianissimo|e4 e5 Nf3 Nc6 Bc4 Bc5 d3 Nf6
Italiana: Gambito Evans|e4 e5 Nf3 Nc6 Bc4 Bc5 b4
Defesa dos Dois Cavalos|e4 e5 Nf3 Nc6 Bc4 Nf6
Dois Cavalos: Ataque Fegatello|e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7
Dois Cavalos: Linha Principal|e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5
Abertura Escocesa|e4 e5 Nf3 Nc6 d4 exd4 Nxd4
Gambito Escocês|e4 e5 Nf3 Nc6 d4 exd4 Bc4
Abertura dos Quatro Cavalos|e4 e5 Nf3 Nc6 Nc3 Nf6
Defesa Petrov|e4 e5 Nf3 Nf6
Defesa Philidor|e4 e5 Nf3 d6
Gambito do Rei|e4 e5 f4
Gambito do Rei Aceito|e4 e5 f4 exf4 Nf3
Abertura Vienense|e4 e5 Nc3
Abertura do Bispo|e4 e5 Bc4
Abertura do Centro|e4 e5 d4 exd4
Abertura do Peão da Dama|d4
Peão da Dama Fechado|d4 d5
Gambito da Dama|d4 d5 c4
Gambito da Dama Aceito|d4 d5 c4 dxc4
Gambito da Dama Recusado|d4 d5 c4 e6
GDR: Ortodoxa|d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3
GDR: Trocas|d4 d5 c4 e6 Nc3 Nf6 cxd5 exd5
Defesa Eslava|d4 d5 c4 c6
Eslava: Linha Principal|d4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5
Defesa Semieslava|d4 d5 c4 c6 Nf3 Nf6 Nc3 e6
Defesa Tarrasch|d4 d5 c4 e6 Nc3 c5
Sistema Londres|d4 d5 Bf4
Sistema Londres|d4 d5 Nf3 Nf6 Bf4
Sistema Londres|d4 Nf6 Bf4
Sistema Londres|d4 Nf6 Nf3 e6 Bf4
Sistema Colle|d4 d5 Nf3 Nf6 e3
Defesa Indiana|d4 Nf6
Defesa Nimzo-Índia|d4 Nf6 c4 e6 Nc3 Bb4
Defesa Índia da Dama|d4 Nf6 c4 e6 Nf3 b6
Abertura Catalã|d4 Nf6 c4 e6 g3 d5 Bg2
Defesa Índia do Rei|d4 Nf6 c4 g6 Nc3 Bg7
Índia do Rei: Clássica|d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5
Defesa Grünfeld|d4 Nf6 c4 g6 Nc3 d5
Defesa Benoni|d4 Nf6 c4 c5 d5
Gambito Benko|d4 Nf6 c4 c5 d5 b5
Gambito Budapeste|d4 Nf6 c4 e5
Ataque Trompowsky|d4 Nf6 Bg5
Defesa Holandesa|d4 f5
Gambito Blackmar-Diemer|d4 d5 e4 dxe4 Nc3
Abertura Inglesa|c4
Inglesa: Siciliana Invertida|c4 e5
Inglesa: Simétrica|c4 c5
Abertura Réti|Nf3
Abertura Réti|Nf3 d5 c4
Ataque Índio do Rei|Nf3 d5 g3
Abertura Larsen|b3
Abertura Bird|f4
`.trim().split('\n').map(l => { const [name, moves] = l.split('|'); return { name, moves: moves.split(' ') }; });

/** Devolve o nome da abertura e quantos meios-lances seguiram a teoria. */
export function findOpening(sans) {
  let name = null, best = 0, book = 0;
  for (const o of LIST) {
    let i = 0;
    while (i < o.moves.length && o.moves[i] === sans[i]) i++;
    book = Math.max(book, i);
    if (i === o.moves.length && i > best) { best = i; name = o.name; }
  }
  return { name, book };
}
