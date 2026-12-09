# Pénzügyek

Egyszerű, böngészőben futó pénzügyi app a „Tranzakciók 2026” Google-táblázathoz:
összesítők, grafikonok, kereső és szerkesztés. Nincs szerver, nincs build: a böngésző
a Google Sheets API-n keresztül olvassa és írja a táblázatot, a felhasználó saját
Google-bejelentkezésével.

- **Áttekintés:** éves kiadás, bevétel, egyenleg; havi és kategóriánkénti bontás.
  Minden szám kattintható, és a hozzá tartozó tételekre szűr.
- **Tételek:** kereső (szöveg, csoport, kategória, hónap, számla, pénznem, összeg),
  soronkénti és csoportos szerkesztés (típus, kategória, megjegyzés).
- **Bemutató:** `?demo` a cím végén, kitalált adatokkal, bejelentkezés nélkül.

## Hogyan számol

Ugyanúgy, mint a táblázat Összesítő füle: csak forintos tételek, a transzferek
kimaradnak, a kiadás minden nem „Bevétel” kategória (a visszatérítés csökkenti),
a bevétel a „Bevétel” kategória.

## Mit ír a táblázatba

Csak a Tranzakciók lap három oszlopát: **Típus**, **Kézi kategória**, **Megjegyzés**.
A „Kategória” oszlop képlete a Kézi kategóriát veszi elsőnek, utána a jóváhagyott,
végül a javasolt kategóriát. Mentés előtt az app az **Azonosító** alapján frissen
megkeresi a sort, így akkor sem ír rossz sorba, ha a táblázat közben változott.

## Beállítás

A Google Cloud Console-ban (projektszám: 418626168896) az OAuth kliens
**Authorized JavaScript origins** listájában szerepelnie kell az app címének
(`https://tcsikos.github.io`). A projektben engedélyezni kell a Google Sheets API-t,
és ha az OAuth consent screen „Testing” módban van, a saját fiókodnak a tesztfelhasználók
között kell lennie.

## Fájlok

- `index.html` – váz
- `style.css` – megjelenés (világos és sötét mód)
- `app.js` – minden logika; a beállítások a fájl elején (`CONFIG`)
