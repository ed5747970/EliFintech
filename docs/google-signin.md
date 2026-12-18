# התחברות עם Google (גרסה 2.13)

ההתחברות היא רשות. בלי התחברות האתר עובד כמו קודם והנתונים נשארים בדפדפן בלבד.

## איך זה עובד
- האתר מבקש מ-Google הרשאה אחת לכתיבה: `drive.appdata`, תיקייה מוסתרת שרק האפליקציה הזו רואה ב-Google Drive של המשתמש. הוא לא רואה שום קובץ אחר ב-Drive. בנוסף מתבקשת כתובת האימייל, רק כדי להציג "מחובר בתור".
- אין שרת: הדפדפן מדבר ישירות עם Google (OAuth 2.0 for client-side web apps). הטוקן תקף כשעה; אחרי זה האתר מבקש טוקן חדש בשקט פעם אחת בכל ביקור.
- הנתונים נשמרים בקובץ `moneyplan.json` (אותו מבנה כמו קובץ גיבוי). כל שינוי עולה ל-Drive אחרי כ-2.5 שניות.
- במכשיר חדש וריק: הנתונים נטענים מ-Drive. אם גם במכשיר וגם ב-Drive יש נתונים שונים, המשתמש בוחר אילו לשמור.
- נתונים שנטענים מ-Drive עוברים `MP.sanitize` כמו כל קובץ גיבוי. ה-CSP מתיר רק את `www.googleapis.com` ו-`oauth2.googleapis.com`; אין סקריפט חיצוני.

## הקמה חד-פעמית ב-Google Cloud
1. https://console.cloud.google.com → פרויקט חדש (למשל "Money Plan").
2. APIs & Services → Library → Google Drive API → Enable.
3. Google Auth Platform (OAuth consent screen) → Get started: שם האפליקציה, אימייל תמיכה, Audience = External, אימייל ליצירת קשר → Create.
4. Data access → Add or remove scopes → לסמן `.../auth/drive.appdata` ו-`.../auth/userinfo.email` → Save.
5. Clients → Create client → Web application. Authorized JavaScript origins: `https://ed5747970.github.io`. Authorized redirect URIs: `https://ed5747970.github.io/EliFintech/`.
6. Audience → Publish app (אחרת רק Test users יכולים להתחבר). שתי ההרשאות אינן רגישות, לכן לא נדרש אימות של Google.
7. להעתיק את ה-Client ID ולשים אותו ב-`CLIENT_ID` בקובץ `web/js/gsync.js`. כל עוד הוא ריק, כפתור ההתחברות לא מוצג.
