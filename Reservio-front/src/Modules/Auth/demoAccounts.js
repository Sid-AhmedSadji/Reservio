const KEY = 'reservio-demo-accounts-v1';
const seeds = [
    { _id: 'demo-admin', nom: 'Administration démo', email: 'admin@example.com', role: 'admin', actif: true },
    { _id: 'demo-partenaire', nom: 'Atelier démo', email: 'partenaire@example.com', role: 'partenaire', actif: true },
    { _id: 'demo-usager', nom: 'Camille Martin', email: 'camille@example.com', role: 'usager', actif: true },
];
export const demoAccounts = () => JSON.parse(localStorage.getItem(KEY) || 'null') || seeds;
export function createDemoAccount(input) {
    const accounts = demoAccounts();
    if (accounts.some(account => account.email.toLowerCase() === input.email.trim().toLowerCase())) throw new Error('Cet e-mail est déjà utilisé.');
    accounts.push({ _id: crypto.randomUUID(), nom: input.nom, email: input.email.trim().toLowerCase(), role: input.role, actif: true });
    localStorage.setItem(KEY, JSON.stringify(accounts));
}
export function toggleDemoAccount(account) {
    if (account.role === 'admin') throw new Error('Les administrateurs sont protégés.');
    localStorage.setItem(KEY, JSON.stringify(demoAccounts().map(item => item._id === account._id ? { ...item, actif: !item.actif } : item)));
}
