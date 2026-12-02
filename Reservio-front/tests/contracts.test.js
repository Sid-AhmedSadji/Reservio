import test from 'node:test';
import assert from 'node:assert/strict';
import {payload} from '../src/shared/format.js';
import paiement from '../src/Modules/Paiement/index.js';
import notification from '../src/Modules/Notification/index.js';
import {mutateDemo,readDemo} from '../src/shared/api.js';
const memory=new Map();
globalThis.localStorage={getItem:k=>memory.get(k)||null,setItem:(k,v)=>memory.set(k,v)};
test('les montants sont envoyés en centimes et les références vides omises',()=>{assert.deepEqual(payload(paiement.fields,{titre:'Test',montant:'19.99',reservationId:''}),{titre:'Test',montant:1999});});
test('une modification de paiement ne modifie pas les données du prestataire',()=>{assert.deepEqual(payload(paiement.fields,{titre:'Corrigé',montant:100,scenario:'accepte',reservationId:'abc'},true),{titre:'Corrigé'});});
test('un refus est conservé et une indisponibilité ne crée pas de paiement',()=>{memory.clear();const before=readDemo().paiement.length;assert.throws(()=>mutateDemo('paiement','POST',{montant:1200,scenario:'refuse'},undefined,{role:'partenaire'}),/refus/i);assert.equal(readDemo().paiement.length,before+1);assert.equal(readDemo().paiement.at(-1).statut,'refuse');assert.throws(()=>mutateDemo('paiement','POST',{montant:1200,scenario:'indisponible'},undefined,{role:'partenaire'}),/indisponible/);assert.equal(readDemo().paiement.length,before+1);});
test('les notifications reflètent les opérations réellement exposées par le backend',()=>{assert.equal(notification.readonly,true);});

test('démonstration : création et statut réservés au partenaire, expiration conservée',()=>{
    memory.clear();
    assert.throws(()=>mutateDemo('reservation','POST',{nom:'Visiteur'}),/partenaire/);
    const partenaire={_id:'demo-partenaire',role:'partenaire'};
    const reservation=mutateDemo('reservation','POST',{nom:'Client'},undefined,partenaire);
    assert.equal(reservation.partenaireId,partenaire._id);
    assert.equal(reservation.status,'en_attente');
    assert.equal(new Date(reservation.expiresAt)-new Date(reservation.createdAt),15*60*1000);
    assert.throws(()=>mutateDemo('reservation','PATCH',{status:'confirmee'},reservation._id),/partenaire/);
    mutateDemo('reservation','PATCH',{status:'confirmee'},reservation._id,partenaire);
    const updated=readDemo().reservation.find(r=>r._id===reservation._id);
    assert.equal(updated.status,'confirmee');
    assert.equal(updated.expiresAt,reservation.expiresAt);
});
