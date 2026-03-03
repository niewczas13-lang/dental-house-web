const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const bodyParser = require('body-parser');
const path = require('path');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = "radom-dental-2026"; 

// Definicja lekarzy (potrzebna do logiki 'ANY')
const PROVIDERS = ["Katarzyna Giemza", "Filip", "Magda"];

app.use(cors());
app.use(bodyParser.json());
app.use(express.static('.'));

const db = new sqlite3.Database('./visits.db', (err) => {
    if (err) console.error(err.message);
});

db.run(`CREATE TABLE IF NOT EXISTS appointments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    date TEXT NOT NULL,
    time TEXT NOT NULL,
    provider TEXT NOT NULL,
    reason TEXT,
    status TEXT DEFAULT 'OCZEKUJĄCA',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
)`);

app.post('/api/book', (req, res) => {
    const { name, phone, date, time, provider, reason } = req.body;
    if (!name || !phone || !date || !time || !provider) {
        return res.status(400).json({ error: "Wszystkie pola są wymagane" });
    }
    const sql = `INSERT INTO appointments (name, phone, date, time, provider, reason) VALUES (?, ?, ?, ?, ?, ?)`;
    db.run(sql, [name, phone, date, time, provider, reason], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ id: this.lastID, message: "Twoja prośba o wizytę została wysłana." });
    });
});

// API dla Admina: Ręczne dodanie wizyty (od razu POTWIERDZONA)
app.post('/api/admin/appointments', (req, res) => {
    const pass = req.headers['x-admin-password'];
    if (pass !== ADMIN_PASSWORD) return res.status(401).json({ error: "Błąd autoryzacji" });
    
    const { name, phone, date, time, provider, reason } = req.body;
    const sql = `INSERT INTO appointments (name, phone, date, time, provider, reason, status) VALUES (?, ?, ?, ?, ?, ?, 'POTWIERDZONA')`;
    db.run(sql, [name, phone, date, time, provider, reason], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ id: this.lastID, message: "Wizyta dodana pomyślnie." });
    });
});

app.get('/api/admin/appointments', (req, res) => {
    const pass = req.headers['x-admin-password'];
    if (pass !== ADMIN_PASSWORD) return res.status(401).json({ error: "Błąd autoryzacji" });
    db.all(`SELECT * FROM appointments ORDER BY date ASC, time ASC`, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.patch('/api/admin/appointments/:id', (req, res) => {
    const pass = req.headers['x-admin-password'];
    const { status } = req.body;
    if (pass !== ADMIN_PASSWORD) return res.status(401).json({ error: "Błąd autoryzacji" });
    db.run(`UPDATE appointments SET status = ? WHERE id = ?`, [status, req.params.id], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: "Status zaktualizowany" });
    });
});

// Kluczowa poprawka logiki zajętości
app.get('/api/busy-slots', (req, res) => {
    const { date, provider } = req.query;
    
    if (provider === 'ANY') {
        // Jeśli 'Obojętnie', slot jest zajęty TYLKO jeśli wszyscy lekarze mają zajęte
        const sql = `SELECT time, COUNT(*) as count FROM appointments WHERE date = ? AND status = 'POTWIERDZONA' GROUP BY time`;
        db.all(sql, [date], (err, rows) => {
            if (err) return res.status(500).json({ error: err.message });
            // Termin jest zajęty tylko jeśli liczba rezerwacji >= liczbie lekarzy
            const busySlots = rows.filter(row => row.count >= PROVIDERS.length).map(row => row.time);
            res.json(busySlots);
        });
    } else {
        // Logika dla konkretnego lekarza
        const sql = `SELECT time FROM appointments WHERE date = ? AND provider = ? AND status = 'POTWIERDZONA'`;
        db.all(sql, [date, provider], (err, rows) => {
            if (err) return res.status(500).json({ error: err.message });
            const busySlots = rows.map(row => row.time);
            res.json(busySlots);
        });
    }
});

// API dla Admina: Masowy Urlop (blokowanie całego dnia)
app.post('/api/admin/vacation', (req, res) => {
    const pass = req.headers['x-admin-password'];
    if (pass !== ADMIN_PASSWORD) return res.status(401).json({ error: "Błąd autoryzacji" });
    
    const { date, provider } = req.body;
    const slots = ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00"];
    
    const stmt = db.prepare(`INSERT INTO appointments (name, phone, date, time, provider, reason, status) VALUES ('URLOP', '-', ?, ?, ?, 'Dzień wolny', 'POTWIERDZONA')`);
    
    db.serialize(() => {
        slots.forEach(time => {
            stmt.run([date, time, provider]);
        });
        stmt.finalize();
        res.json({ message: `Dzień ${date} został zablokowany jako URLOP dla ${provider}.` });
    });
});

app.listen(PORT, () => {
    console.log(`Serwer Dental House działa na http://localhost:${PORT}`);
});
