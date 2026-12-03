// Executed only when the Mongo volume is first initialized.
for (const name of ['identity', 'catalogue', 'reservations', 'payments', 'notifications']) {
    const database = `reservio_v2_${name}`;
    db.getSiblingDB(database).createUser({
        user: name,
        pwd: process.env[`${name.toUpperCase()}_DB_PASSWORD`],
        roles: [{ role: 'readWrite', db: database }],
    });
}
