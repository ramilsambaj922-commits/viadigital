# ViaDigital.kz

Нақты жұмыс істейтін сайт: Node.js сервері + SQLite дерекқоры. Сыртқы пакет орнатудың қажеті жоқ.

## Мүмкіндіктері
- Тіркелу / кіру (құпиясөз scrypt арқылы шифрланады, сессия HttpOnly cookie-де)
- Жеке кабинет: жоба қосу/жою, пікір қалдыру
- Мақалалар, жобалар, пікірлер дерекқордан жүктеледі
- Іздеу және санат бойынша сүзгі
- Қауіпсіздік: әрекет санын шектеу, деректі тексеру, CSP және басқа тақырыптар

## Жергілікті іске қосу
Node.js 22.13 немесе одан жаңа нұсқасы қажет (https://nodejs.org).

    cd viadigital
    node server.js

Браузерде http://localhost:3000 ашыңыз. Дерекқор `data/viadigital.db` файлына жазылады.

## Интернетке шығару (viadigital.kz)
1. Хостинг: Node.js қолдайтын кез келген (VPS: ps.kz, hoster.kz, Hetzner; немесе Render, Railway, Fly.io).
2. `data/` қалтасы жоғалмауы керек. Render/Railway/Fly-да Persistent Disk (Volume) қосып, `DATA_DIR=/жол` айнымалысын беріңіз.
3. Орта айнымалылары: `NODE_ENV=production`, `PORT` (хостинг береді).
4. HTTPS міндетті (production-да cookie `Secure`). Хостинг береді, VPS-те nginx + certbot (Let's Encrypt).
5. Домен: тіркеушіде A-жазбасын сервер IP-іне (немесе CNAME хостингке) бағыттаңыз.
6. VPS-те: `NODE_ENV=production PORT=3000 pm2 start server.js --name viadigital`, nginx 443 → 3000.
7. `data/viadigital.db` файлының резервтік көшірмесін үнемі жасап тұрыңыз.

## Мазмұнды өзгерту
Бастапқы мақалалар мен 3 демо-жоба `server.js` ішінде (seed бөлімі). Өз мәтініңізбен ауыстырыңыз.
