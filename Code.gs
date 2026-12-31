/**
 * =====================================================================
 *  GeneratorPriprema_Sync — trajni školski dnevnik na Google Disku
 * =====================================================================
 *  Radi uz:
 *   - mobilnu PWA  (generator-priprema-mobile, index.html)
 *   - WinUI 3 desktop aplikaciju (GeneratorPriprema)
 *
 *  Šta radi:
 *   - provjerava TAJNI_KLJUC pri SVAKOM zahtjevu (GET i POST),
 *   - automatski kreira tabelu (Spreadsheet) i kartice (tabove):
 *       Ocjene_Dnevnik, Testovi, Kljucevi, Raspored,
 *   - upisuje rezultata testova (dodaj_rezultate),
 *   - vraća testove, ključeve, raspored i kompletan dnevnik (GET),
 *   - prima testove i raspored sa desktop aplikacije (dodaj_testove,
 *     dodaj_raspored) i korekcije ocjena (azuriraj_ocjenu).
 *
 *  POSTAVLJANJE (jednom):
 *   1. Promijenite TAJNI_KLJUC ispod u nešto svoja i dugачko.
 *   2. Apps Script -> Deploy -> New deployment -> Web app.
 *   3. Execute as: Me; Who has access: Anyone.
 *   4. URL kopirajte u PWA (Tab 4) i u desktop aplikaciju (Postavke).
 * =====================================================================
 */

// >>> OVDJE UPISITE SVOJ TAJNI KLJUČ (isti u PWA i u desktop aplikaciji) <<<
const TAJNI_KLJUC = 'GP-SINCRON-2026';

// Ako je prazan, skripta sama kreira novu tabelu na Googlovom Disku.
// Ako želite postojeću tabelu, upišite njen ID (dio URL-a /d/TAJ_ID/edit).
const ID_POSTOJECE_TABELE = '';

const ZAGLAVLJA = {
  Ocjene_Dnevnik: ['ID', 'Vrijeme', 'Ucenik', 'Razred', 'Predmet', 'Test', 'TestID', 'Grupa',
                   'Datum', 'Bodovi', 'Ukupno', 'Postotak', 'Ocjena', 'Izlasci', 'VanEkranaSec',
                   'PotpisIspravan', 'Detalji', 'Korekcija', 'Napomena'],
  Testovi:        ['ID', 'Naziv', 'Odjeljenje', 'Predmet', 'TrajanjeSec', 'PitanjaJSON', 'Azurirano'],
  Kljucevi:       ['ID_testa', 'Odjeljenje', 'KljucJSON', 'Azurirano'],
  Raspored:       ['Dan', 'Vrijeme', 'Predmet', 'Razred', 'Jedinica', 'Azurirano']
};

/* ============================= GET ============================= */

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (!provjeriKljuc(p.tajni_kljuc)) return jsonOdgovor({ greska: 'Nevažeći tajni ključ.' });

  switch (p.akcija) {
    case 'testovi':  return odgovorTestovi();
    case 'kljucevi': return odgovorKljucevi();
    case 'raspored': return odgovorRaspored();
    case 'dnevnik':  return odgovorDnevnik(p);
    case 'info':     return odgovorInfo();
    default:
      return jsonOdgovor({ status: 'OK', poruka: 'GeneratorPriprema_Sync radi.',
                           akcije: ['testovi', 'kljucevi', 'raspored', 'dnevnik'] });
  }
}

/* ============================= POST ============================= */

function doPost(e) {
  let tijelo = {};
  try {
    tijelo = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (d) {
    return jsonOdgovor({ greska: 'Neispravan JSON u tijelu zahtjeva.' });
  }
  if (!provjeriKljuc(tijelo.tajni_kljuc)) return jsonOdgovor({ greska: 'Nevažeći tajni ključ.' });

  switch (tijelo.akcija) {
    case 'dodaj_rezultate': return dodajRezultate(tijelo.rezultati || []);
    case 'dodaj_testove':   return dodajTestove(tijelo.testovi || []);
    case 'dodaj_kljucevi':  return dodajKljuceve(tijelo.kljucevi || {});
    case 'dodaj_raspored':  return dodajRaspored(tijelo);
    case 'azuriraj_ocjenu': return azurirajOcjenu(tijelo);
    case 'obrisi_testove':  return obrisiteTestove(tijelo.ids || []);
    default:
      return jsonOdgovor({ greska: 'Nepoznata akcija: ' + tijelo.akcija });
  }
}

/* ============================ POMOĆNO ============================ */

function provjeriKljuc(kljuc) {
  return String(kljuc || '') === String(TAJNI_KLJUC);
}

function jsonOdgovor(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getSs() {
  if (ID_POSTOJECE_TABELE) {
    return SpreadsheetApp.openById(ID_POSTOJECE_TABELE);
  }
  const postojeca = PropertiesService.getScriptProperties().getProperty('ID_SHEET');
  if (postojeca) {
    try { return SpreadsheetApp.openById(postojeca); } catch (d) { /* nastavi dalej */ }
  }
  // Prvi put: kreiraj novu tabelu "GeneratorPriprema_Dnevnik" na Google Disku.
  const nova = SpreadsheetApp.create('GeneratorPriprema_Dnevnik');
  PropertiesService.getScriptProperties().setProperty('ID_SHEET', nova.getId());
  // Ukloni prazni "Sheet1" ako ostane.
  const list = nova.getSheets();
  if (list.length === 1 && list[0].getName() === 'Sheet1') nova.deleteSheet(list[0]);
  return nova;
}

/** Vraća karticu (tab); ako ne postoji, kreira je sa zaglavljem i zamrzava prvi red. */
function getSheet(naziv) {
  const ss = getSs();
  let sheet = ss.getSheetByName(naziv);
  if (!sheet) {
    sheet = ss.insertSheet(naziv);
    sheet.getRange(1, 1, 1, ZAGLAVLJA[naziv].length).setValues([ZAGLAVLJA[naziv]]);
    sheet.getRange(1, 1, 1, ZAGLAVLJA[naziv].length).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function sada() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Europe/Sarajevo', 'yyyy-MM-dd HH:mm:ss');
}

/** Pronalazi red sa datim ID-jem u prvoj koloni; -1 ako ne postoji. */
function nadjiRed(sheet, id) {
  const vrijednosti = sheet.getRange(1, 1, Math.max(sheet.getLastRow(), 1), 1).getValues();
  for (let i = 1; i < vrijednosti.length; i++) {
    if (String(vrijednosti[i][0]) === String(id)) return i + 1; // 1-bazirano, +1 za red
  }
  return -1;
}

/* ======================= REZULTATI (DNEVNIK) ======================= */

function dodajRezultate(rezultati) {
  const sheet = getSheet('Ocjene_Dnevnik');
  const predmetiPoTestu = predmetiPoTestu();
  let upisano = 0, azurirano = 0;

  rezultati.forEach(r => {
    if (!r || !r.id) return;
    const datumObj = r.vrijeme ? new Date(r.vrijeme) : new Date();
    const red = nadjiRed(sheet, r.id);
    const retci = [[
      String(r.id),
      r.vrijeme || sada(),
      r.ime || '',
      r.odjeljenje || r.razred || '',
      predmetiPoTestu[String(r.idTesta || '')] || r.predmet || '',
      r.nazivTesta || r.idTesta || '',
      String(r.idTesta || ''),
      r.grupa || '',
      Utilities.formatDate(datumObj, Session.getScriptTimeZone() || 'Europe/Sarajevo', 'yyyy-MM-dd'),
      Number(r.bodovi || 0),
      Number(r.ukupno || 0),
      Number(r.procenat || 0),
      Number(r.ocjena || 0),
      Number(r.izlasci || 0),
      Number(r.vanSec || 0),
      r.autentican === true ? 'DA' : 'NE',
      JSON.stringify(r.detalji || []),
      '', // Korekcija (popunjava nastavnik kasnije)
      r.napomena || ''
    ]];

    if (red > 0) {
      // Upsert: zadrži postojeću korekciju/napomenu ako novih nema.
      const staro = sheet.getRange(red, 18, 1, 2).getValues()[0];
      if (retci[0][17] === '') retci[0][17] = staro[0];
      if (retci[0][18] === '') retci[0][18] = staro[1];
      sheet.getRange(red, 1, 1, retci[0].length).setValues(retci);
      azurirano++;
    } else {
      sheet.appendRow(retci[0]);
      upisano++;
    }
  });

  return jsonOdgovor({ status: 'OK', upisano: upisano, azurirano: azurirano });
}

function predmetiPoTestu() {
  const mapa = {};
  const sheet = getSs().getSheetByName('Testovi');
  if (!sheet || sheet.getLastRow() < 2) return mapa;
  const redci = sheet.getRange(2, 1, sheet.getLastRow() - 1, 4).getValues();
  redci.forEach(r => { if (r[0]) mapa[String(r[0])] = r[3] || ''; });
  return mapa;
}

/** Vraća ID i URL tabele dnevnika (korisno za "Napravi kopiju" predloška). */
function odgovorInfo() {
  const ss = getSs();
  return jsonOdgovor({ status: 'OK', id_tabele: ss.getId(), url_tabele: ss.getUrl(),
                       link_kopija: ss.getUrl().replace(/\/edit.*$/, '') + '/copy' });
}

function odgovorDnevnik(p) {
  const sheet = getSheet('Ocjene_Dnevnik');
  if (sheet.getLastRow() < 2) return jsonOdgovor({ status: 'OK', rezultati: [] });

  const zaglavlje = ZAGLAVLJA.Ocjene_Dnevnik;
  const redci = sheet.getRange(2, 1, sheet.getLastRow() - 1, zaglavlje.length).getValues();
  const filtrirano = redci.filter(r => {
    const obj = izRetkaOCjena(zaglavlje, r);
    if (p.razred && String(obj.odjeljenje).toLowerCase() !== String(p.razred).toLowerCase()) return false;
    if (p.ucenik && String(obj.ime).toLowerCase().indexOf(String(p.ucenik).toLowerCase()) < 0) return false;
    if (p.test && String(obj.idTesta) !== String(p.test)) return false;
    return true;
  }).map(izRetkaOCjena);

  return jsonOdgovor({ status: 'OK', rezultati: filtrirano });
}

function izRetkaOCjena(zaglavlje, r) {
  const o = {};
  zaglavlje.forEach((n, i) => o[n] = r[i]);
  let detalji = [];
  try { detalji = JSON.parse(o.Detalji || '[]'); } catch (d) { detalji = []; }
  return {
    id: String(o.ID),
    vrijeme: String(o.Vrijeme),
    datum: String(o.Datum),
    ime: String(o.Ucenik),
    odjeljenje: String(o.Razred),
    predmet: String(o.Predmet),
    nazivTesta: String(o.Test),
    idTesta: String(o.TestID),
    grupa: String(o.Grupa),
    bodovi: Number(o.Bodovi) || 0,
    ukupno: Number(o.Ukupno) || 0,
    procenat: Number(o.Postotak) || 0,
    ocjena: Number(o.Ocjena) || 0,
    korekcija: o.Korekcija === '' ? null : (Number(o.Korekcija) || null),
    izlasci: Number(o.Izlasci) || 0,
    vanSec: Number(o.VanEkranaSec) || 0,
    autentican: o.PotpisIspravan === 'DA',
    napomena: String(o.Napomena || ''),
    detalji: detalji
  };
}

function azurirajOcjenu(tijelo) {
  if (!tijelo.id) return jsonOdgovor({ greska: 'Nedostaje id rezultata.' });
  const sheet = getSheet('Ocjene_Dnevnik');
  const red = nadjiRed(sheet, tijelo.id);
  if (red < 0) return jsonOdgovor({ greska: 'Rezultat sa ID "' + tijelo.id + '" nije pronađen.' });

  if (tijelo.ocjena !== undefined && tijelo.ocjena !== null && tijelo.ocjena !== '') {
    sheet.getRange(red, 18).setValue(Number(tijelo.ocjena)); // Korekcija
  }
  if (tijelo.napomena !== undefined) {
    sheet.getRange(red, 19).setValue(String(tijelo.napomena)); // Napomena
  }
  return jsonOdgovor({ status: 'OK', azurirano: String(tijelo.id) });
}

/* ============================== TESTOVI ============================== */

function dodajTestove(testovi) {
  const sheetT = getSheet('Testovi');
  const sheetK = getSheet('Kljucevi');
  let upisano = 0;

  testovi.forEach(t => {
    if (!t || !t.id || !Array.isArray(t.pitanja)) return;
    const pitanjaJson = JSON.stringify(t.pitanja);
    const redT = nadjiRed(sheetT, t.id);
    const redciT = [[
      String(t.id), t.naziv || '', t.odjeljenje || '', t.predmet || '',
      Number(t.trajanjeSec || 60), pitanjaJson, sada()
    ]];
    if (redT > 0) sheetT.getRange(redT, 1, 1, redciT[0].length).setValues(redciT);
    else { sheetT.appendRow(redciT[0]); upisano++; }

    // Ključ testa (tačni indeksi) — mobilna aplikacija ga koristi za bodovanje.
    const redK = nadjiRed(sheetK, t.id);
    const kljucJson = JSON.stringify({ id: String(t.id), pitanja: t.pitanja, odjeljenje: t.odjeljenje || '' });
    const redciK = [[String(t.id), t.odjeljenje || '', kljucJson, sada()]];
    if (redK > 0) sheetK.getRange(redK, 1, 1, redciK[0].length).setValues(redciK);
    else sheetK.appendRow(redciK[0]);
  });

  return jsonOdgovor({ status: 'OK', upisano: upisano });
}

function odgovorTestovi() {
  const sheet = getSheet('Testovi');
  if (sheet.getLastRow() < 2) return jsonOdgovor({ status: 'OK', testovi: [] });

  const redci = sheet.getRange(2, 1, sheet.getLastRow() - 1, 7).getValues();
  const testovi = redci.filter(r => r[0]).map(r => {
    let pitanja = [];
    try { pitanja = JSON.parse(r[5] || '[]'); } catch (d) { pitanja = []; }
    return {
      id: String(r[0]), naziv: String(r[1]), odjeljenje: String(r[2]),
      predmet: String(r[3]), trajanjeSec: Number(r[4]) || 60, pitanja: pitanja
    };
  });
  return jsonOdgovor({ status: 'OK', testovi: testovi });
}

/** Briše testove po ID-jevima iz kartica "Testovi" i "Kljucevi".
 *  Prima niz id-ova (tijelo.ids). Redovi se brišu silazno po broju reda
 *  da brisanje ne pomjeri još neprorađene redove. */
function obrisiteTestove(ids) {
  const lista = (Array.isArray(ids) ? ids : []).map(String).map(s => s.trim()).filter(Boolean);
  if (!lista.length) return jsonOdgovor({ greska: 'Nije proslijeđen nijedan ID testa.' });

  const sheetT = getSheet('Testovi');
  const sheetK = getSheet('Kljucevi');

  const nacIredove = (sheet) => lista
    .map(id => ({ id: id, red: nadjiRed(sheet, id) }))
    .filter(x => x.red > 0)
    .sort((a, b) => b.red - a.red);

  let obrisanoT = 0, obrisanoK = 0;
  nacIredove(sheetT).forEach(x => { sheetT.deleteRow(x.red); obrisanoT++; });
  nacIredove(sheetK).forEach(x => { sheetK.deleteRow(x.red); obrisanoK++; });

  return jsonOdgovor({
    status: 'OK',
    obrisano_testovi: obrisanoT,
    obrisano_kljucevi: obrisanoK,
    trazeno: lista.length
  });
}

/* ============================== KLJUČEVI ============================== */

function dodajKljucevi(kljuceviMapa) {
  const sheet = getSheet('Kljucevi');
  let upisano = 0;
  Object.keys(kljuceviMapa).forEach(id => {
    const k = kljuceviMapa[id];
    const red = nadjiRed(sheet, id);
    const kljucJson = JSON.stringify(k);
    const redci = [[String(id), k.odjeljenje || '', kljucJson, sada()]];
    if (red > 0) sheet.getRange(red, 1, 1, redci[0].length).setValues(redci);
    else { sheet.appendRow(redci[0]); upisano++; }
  });
  return jsonOdgovor({ status: 'OK', upisano: upisano });
}

function odgovorKljucevi() {
  const sheet = getSheet('Kljucevi');
  const rezultat = {};
  if (sheet.getLastRow() < 2) return jsonOdgovor({ status: 'OK', kljucevi: rezultat });

  const redci = sheet.getRange(2, 1, sheet.getLastRow() - 1, 3).getValues();
  redci.forEach(r => {
    if (!r[0]) return;
    try {
      const k = JSON.parse(r[2] || '{}');
      k.odjeljenje = r[1] || k.odjeljenje || '';
      rezultat[String(r[0])] = k;
    } catch (d) { /* preskoči neispravan red */ }
  });
  return jsonOdgovor({ status: 'OK', kljucevi: rezultat });
}

/* ============================== RASPORED ============================== */

function dodajRaspored(tijelo) {
  // Puna zamjena kartice Raspored: pošiljalac šalje kompletan raspored.
  const jedinice = Array.isArray(tijelo.jedinice) ? tijelo.jedinice
                 : Array.isArray(tijelo.dan) ? tijelo.dan : [];
  const sheet = getSheet('Raspored');
  if (sheet.getLastRow() > 1) sheet.deleteRows(2, sheet.getLastRow() - 1);

  jedinice.forEach(j => {
    sheet.appendRow([
      String(j.dan || ''), String(j.sat || j.vrijeme || ''), String(j.predmet || j.naziv || ''),
      String(j.razred || j.odjeljenje || ''), String(j.jedinica || j.opis || ''), sada()
    ]);
  });
  return jsonOdgovor({ status: 'OK', upisano: jedinice.length });
}

function odgovorRaspored() {
  const sheet = getSheet('Raspored');
  const jedinice = [];
  if (sheet.getLastRow() > 1) {
    const redci = sheet.getRange(2, 1, sheet.getLastRow() - 1, 5).getValues();
    redci.forEach(r => {
      if (!r[0] && !r[1] && !r[2]) return;
      jedinice.push({ dan: String(r[0]), sat: String(r[1]), predmet: String(r[2]),
                      razred: String(r[3]), jedinica: String(r[4]) });
    });
  }
  return jsonOdgovor({ status: 'OK', raspored: { jedinice: jedinice } });
}