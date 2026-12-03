import test from 'node:test';
import assert from 'node:assert/strict';
import {payload} from '../src/shared/format.js';
import paiement from '../src/Modules/Paiement/index.js';
import notification from '../src/Modules/Notification/index.js';
test('les montants sont envoyés en centimes et les références vides omises',()=>{assert.deepEqual(payload(paiement.fields,{titre:'Test',montant:'19.99',reservationId:''}),{titre:'Test',montant:1999});});
test('une modification de paiement ne modifie pas les données du prestataire',()=>{assert.deepEqual(payload(paiement.fields,{titre:'Corrigé',montant:100,scenario:'accepte',reservationId:'abc'},true),{titre:'Corrigé'});});
test('les notifications reflètent les opérations réellement exposées par le backend',()=>{assert.equal(notification.readonly,true);});
