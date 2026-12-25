#!/usr/bin/env python3
"""Generate docker/seed/test_chinook.db with rich Chinook-like schema for live SQLite tests."""

import os
import sqlite3

DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "test_chinook.db")


def main():
    if os.path.exists(DB_PATH):
        os.remove(DB_PATH)

    conn = sqlite3.connect(DB_PATH)
    conn.execute("PRAGMA foreign_keys = ON;")

    conn.executescript(
        """
        CREATE TABLE artists (
            ArtistId INTEGER PRIMARY KEY AUTOINCREMENT,
            Name TEXT NOT NULL
        );

        CREATE TABLE albums (
            AlbumId INTEGER PRIMARY KEY AUTOINCREMENT,
            Title TEXT NOT NULL,
            ArtistId INTEGER NOT NULL,
            FOREIGN KEY (ArtistId) REFERENCES artists(ArtistId) ON DELETE CASCADE
        );

        CREATE TABLE tracks (
            TrackId INTEGER PRIMARY KEY AUTOINCREMENT,
            Name TEXT NOT NULL,
            AlbumId INTEGER,
            Genre TEXT NOT NULL,
            Milliseconds INTEGER NOT NULL,
            UnitPrice REAL NOT NULL,
            FOREIGN KEY (AlbumId) REFERENCES albums(AlbumId) ON DELETE SET NULL
        );

        CREATE TABLE employees (
            EmployeeId INTEGER PRIMARY KEY AUTOINCREMENT,
            LastName TEXT NOT NULL,
            FirstName TEXT NOT NULL,
            Title TEXT,
            ReportsTo INTEGER,
            Email TEXT UNIQUE,
            FOREIGN KEY (ReportsTo) REFERENCES employees(EmployeeId) ON DELETE SET NULL
        );

        CREATE TABLE customers (
            CustomerId INTEGER PRIMARY KEY AUTOINCREMENT,
            FirstName TEXT NOT NULL,
            LastName TEXT NOT NULL,
            Country TEXT NOT NULL,
            Email TEXT NOT NULL UNIQUE,
            SupportRepId INTEGER,
            FOREIGN KEY (SupportRepId) REFERENCES employees(EmployeeId) ON DELETE SET NULL
        );

        CREATE TABLE invoices (
            InvoiceId INTEGER PRIMARY KEY AUTOINCREMENT,
            CustomerId INTEGER NOT NULL,
            InvoiceDate TEXT NOT NULL,
            BillingCountry TEXT NOT NULL,
            Total REAL NOT NULL,
            FOREIGN KEY (CustomerId) REFERENCES customers(CustomerId) ON DELETE CASCADE
        );

        CREATE TABLE invoice_items (
            InvoiceLineId INTEGER PRIMARY KEY AUTOINCREMENT,
            InvoiceId INTEGER NOT NULL,
            TrackId INTEGER NOT NULL,
            UnitPrice REAL NOT NULL,
            Quantity INTEGER NOT NULL,
            FOREIGN KEY (InvoiceId) REFERENCES invoices(InvoiceId) ON DELETE CASCADE,
            FOREIGN KEY (TrackId) REFERENCES tracks(TrackId) ON DELETE RESTRICT
        );

        CREATE TABLE audit_log (
            AuditId INTEGER PRIMARY KEY AUTOINCREMENT,
            TableName TEXT NOT NULL,
            Action TEXT NOT NULL,
            RecordId INTEGER,
            Details TEXT
        );

        -- Indexes
        CREATE INDEX idx_albums_artist ON albums(ArtistId);
        CREATE INDEX idx_tracks_album ON tracks(AlbumId);
        CREATE INDEX idx_tracks_genre ON tracks(Genre);
        CREATE INDEX idx_customers_country ON customers(Country);
        CREATE INDEX idx_invoices_customer ON invoices(CustomerId);

        -- Views
        CREATE VIEW v_track_details AS
        SELECT
            t.TrackId,
            t.Name AS TrackName,
            al.Title AS AlbumTitle,
            ar.Name AS ArtistName,
            t.Genre,
            t.UnitPrice
        FROM tracks t
        LEFT JOIN albums al ON al.AlbumId = t.AlbumId
        LEFT JOIN artists ar ON ar.ArtistId = al.ArtistId;

        CREATE VIEW v_customer_invoices AS
        SELECT
            c.CustomerId,
            c.FirstName || ' ' || c.LastName AS CustomerName,
            c.Country,
            COUNT(i.InvoiceId) AS InvoiceCount,
            COALESCE(SUM(i.Total), 0) AS TotalSpent
        FROM customers c
        LEFT JOIN invoices i ON i.CustomerId = c.CustomerId
        GROUP BY c.CustomerId;

        -- Trigger
        CREATE TRIGGER trg_invoices_audit
        AFTER INSERT ON invoices
        BEGIN
            INSERT INTO audit_log (TableName, Action, RecordId, Details)
            VALUES ('invoices', 'INSERT', NEW.InvoiceId, 'Total=' || NEW.Total);
        END;

        -- Seed Data
        INSERT INTO artists (Name) VALUES
            ('AC/DC'),
            ('Miles Davis'),
            ('Daft Punk'),
            ('Radiohead');

        INSERT INTO albums (Title, ArtistId) VALUES
            ('Back in Black', 1),
            ('Kind of Blue', 2),
            ('Discovery', 3),
            ('OK Computer', 4);

        INSERT INTO tracks (Name, AlbumId, Genre, Milliseconds, UnitPrice) VALUES
            ('Hells Bells', 1, 'Rock', 312000, 0.99),
            ('Shoot to Thrill', 1, 'Rock', 317000, 0.99),
            ('So What', 2, 'Jazz', 562000, 1.29),
            ('One More Time', 3, 'Electronic', 320000, 0.99),
            ('Paranoid Android', 4, 'Alternative', 383000, 1.29);

        INSERT INTO employees (LastName, FirstName, Title, ReportsTo, Email) VALUES
            ('Adams', 'Andrew', 'General Manager', NULL, 'andrew@chinook.test'),
            ('Edwards', 'Nancy', 'Sales Manager', 1, 'nancy@chinook.test'),
            ('Peacock', 'Jane', 'Sales Support Agent', 2, 'jane@chinook.test');

        INSERT INTO customers (FirstName, LastName, Country, Email, SupportRepId) VALUES
            ('Luis', 'Goncalves', 'Brazil', 'luis@example.com', 3),
            ('Leonie', 'Kohler', 'Germany', 'leonie@example.com', 3),
            ('Francois', 'Tremblay', 'Canada', 'francois@example.com', 3),
            ('Bjorn', 'Hansen', 'Norway', 'bjorn@example.com', 2);

        INSERT INTO invoices (CustomerId, InvoiceDate, BillingCountry, Total) VALUES
            (1, '2025-01-15', 'Brazil', 1.98),
            (2, '2025-02-20', 'Germany', 1.29),
            (3, '2025-03-05', 'Canada', 2.28);

        INSERT INTO invoice_items (InvoiceId, TrackId, UnitPrice, Quantity) VALUES
            (1, 1, 0.99, 1),
            (1, 2, 0.99, 1),
            (2, 3, 1.29, 1),
            (3, 4, 0.99, 1),
            (3, 5, 1.29, 1);
        """
    )

    conn.commit()
    conn.close()
    print(f"Created SQLite test database at: {DB_PATH}")


if __name__ == "__main__":
    main()
