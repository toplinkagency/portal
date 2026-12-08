"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const roster = require("../events/tla-v471-export.js");

test("Exportações conservam a categoria, o patrocinador e o pagamento e excluem contactos privados", () => {
  const people = ["STARK", "777"].map((sponsor_name, i) => ({
    category:"sponsor", declared_category:"sponsor", sponsor_name, name:"Pessoa "+i, participant_name:"Pessoa "+i,
    position:i+1, queue_rank:i+1, status:"confirmed", poppo_id:"1000"+i, whatsapp:"+351910000000",
    round_number:1, round_start_time:"2026-12-09T22:20:00Z",
    payment_status:i?"pending":"paid", public_fee_coins_at_registration:20000
  }));
  const participants = roster.formatParticipants(people,"Evento");
  assert.match(participants,/19:20 BRT/);
  assert.match(participants,/🟢 Pessoa 0.*Sponsor · STARK/);
  assert.match(participants,/🔴 Pessoa 1.*Sponsor · 777/);
  for (const csv of [roster.participantsCsv(people),roster.waitlistCsv(people)]) {
    assert.match(csv,/"Patrocinador"/);
    assert.match(csv,/"Sponsor"/);
    assert.match(csv,/"STARK"/);
    assert.match(csv,/"777"/);
    assert.doesNotMatch(csv,/351910000000/);
  }
  assert.doesNotMatch(roster.formatWaitlist(people,"Evento"),/351910000000/);
});

