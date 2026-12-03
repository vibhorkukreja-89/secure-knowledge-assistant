import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { completeAnswer } from "../src/complete.js";

const passwords = {
  doc_id: "all-employee-handbook",
  section: "11.2 Passwords and Multi-Factor Authentication",
  chapter: "11. Information Security",
  number: "11.2",
  text: "Passwords must be at least 14 characters long, and multi-factor authentication (MFA) is mandatory on all Company accounts. Never share a password, even with a colleague or with the IT team.",
};

const devices = {
  doc_id: "all-employee-handbook",
  section: "11.3 Lost or Stolen Devices",
  chapter: "11. Information Security",
  number: "11.3",
  text: "If a laptop, phone or security token is lost or stolen, report it to the IT helpdesk on extension 5000 within 1 hour. Quick reporting lets IT lock the device and wipe it remotely.",
};

const faq = {
  doc_id: "all-employee-handbook",
  section: "26.3 Security and Safety",
  chapter: "26. Frequently Asked Questions",
  number: "26.3",
  text: "**How fast must I report a lost laptop?** Within 1 hour, to the IT helpdesk on extension 5000.\n**How soon must I report an accident or near miss?** Within 24 hours, to Facilities.",
};

const accidents = {
  doc_id: "all-employee-handbook",
  section: "10.6 Reporting Accidents and Near Misses",
  chapter: "10. Health, Safety and Wellbeing at Work",
  number: "10.6",
  text: "Every accident, injury and near miss must be reported to Facilities within 24 hours using the incident form.",
};

const stipend = {
  doc_id: "all-employee-handbook",
  section: "5.4 Home Office Support",
  chapter: "5. Remote and Hybrid Working",
  number: "5.4",
  text: "New hybrid and remote employees receive a one-time home office stipend of 500 USD to buy a desk, chair or other equipment. The Company also reimburses internet costs of up to 30 USD per month for employees who work from home at least two days per week.",
};

const approval = {
  doc_id: "finance-budget-approval",
  section: "Approval Limits",
  text: "Purchases under 1,000 USD need manager approval. Purchases from 1,000 to 10,000 USD need department head approval. Purchases above 10,000 USD need CFO approval.",
};

const quotes = {
  doc_id: "finance-budget-approval",
  section: "Vendor Quotes",
  text: "Any purchase above 5,000 USD requires at least 3 written vendor quotes.",
};

const relocation = {
  doc_id: "all-employee-handbook",
  section: "21.2 Relocation Package",
  number: "21.2",
  text: "For a move requested by the Company, the package includes a relocation lump sum of 4,000 USD for a move within the same country, or 8,000 USD for an international move.",
};

const repayment = {
  doc_id: "all-employee-handbook",
  section: "21.3 Repayment",
  number: "21.3",
  text: "If you leave the Company within 12 months of a Company-requested relocation, you agree to repay a portion of the lump sum, reducing month by month. The details are set out in your relocation letter, which you must sign before the relocation begins.",
};

const eap = {
  doc_id: "all-employee-handbook",
  section: "8.5 Employee Assistance Programme",
  number: "8.5",
  text: "The Employee Assistance Programme (EAP) offers free, confidential counselling to you and your immediate family. You can have up to 6 sessions per issue per year at no cost. The helpline is open 24 hours a day and can be reached on extension 5100 or through the benefits portal.",
};

const allowance = {
  doc_id: "all-employee-handbook",
  section: "19.4 On-Call Allowance",
  number: "19.4",
  text: "Employees on the rota receive an on-call allowance of 150 USD for each full week on call. If you are called out and work for more than 2 hours outside your normal hours during a shift, you receive 4 hours of time off in lieu.",
};

const singapore = {
  doc_id: "all-employee-handbook",
  section: "22.3 Singapore Office",
  number: "22.3",
  text: "The Singapore office is on level 14 of a shared building near the central business district. There is no cafeteria, so employees receive a monthly meal voucher of 200 USD.",
};

describe("Clipped answers", () => {
test("a clipped password sentence keeps the multi-factor rule", () => {
  const result = completeAnswer(
    "Passwords must be at least 14 characters long.",
    "How long must passwords be?",
    [passwords],
    [1],
  );
  assert.match(result.answer, /multi-factor/i);
  assert.deepEqual(result.indexes, [0]);
});

test("a paraphrased lost-laptop answer keeps the helpdesk extension", () => {
  const result = completeAnswer(
    "Lost or stolen devices must be reported within 1 hour.",
    "How soon must a lost laptop be reported?",
    [devices],
    [1],
  );
  assert.match(result.answer, /5000/);
  assert.match(result.answer, /1 hour/);
});

test("the home office stipend keeps the monthly internet amount", () => {
  const result = completeAnswer(
    "New hybrid and remote employees receive a one-time home office stipend of 500 USD to buy a desk, chair or other equipment.",
    "How much is the home office stipend?",
    [stipend],
    [1],
  );
  assert.match(result.answer, /500 USD/);
  assert.match(result.answer, /30 USD/);
});

test("a purchase amount also picks up the quote rule that covers it", () => {
  const result = completeAnswer(
    "Purchases from 1,000 to 10,000 USD need department head approval.",
    "Who must approve a 7,500 USD purchase?",
    [quotes, approval],
    [2],
  );
  assert.match(result.answer, /department head/);
  assert.match(result.answer, /3 written/);
  assert.doesNotMatch(result.answer, /CFO approval/);
});

test("a two-part relocation question keeps the repayment rule", () => {
  const result = completeAnswer(
    "The relocation lump sum for an international move is 8,000 USD.",
    "What relocation lump sum applies to an international move, and when must it be repaid?",
    [relocation, repayment],
    [1],
  );
  assert.match(result.answer, /8,000 USD/);
  assert.match(result.answer, /12 months/);
  assert.ok(result.indexes.includes(1));
});

test("the EAP answer keeps the helpline extension", () => {
  const result = completeAnswer(
    "You can have up to 6 sessions per issue per year at no cost.",
    "How many counselling sessions does the EAP offer?",
    [eap],
    [1],
  );
  assert.match(result.answer, /\b6\b/);
  assert.match(result.answer, /5100/);
});

test("the on-call allowance keeps the time off in lieu", () => {
  const result = completeAnswer(
    "Employees on the rota receive an on-call allowance of 150 USD for each full week on call.",
    "What is the on-call allowance?",
    [allowance],
    [1],
  );
  assert.match(result.answer, /150 USD/);
  assert.match(result.answer, /4 hours/);
});

test("a section pointer is replaced by the sentence that states the extension", () => {
  const pointer = {
    doc_id: "all-employee-handbook",
    section: "9.3 Looking After Equipment",
    number: "9.3",
    text: "Lost or stolen devices must be reported within 1 hour, as explained in Section 11.",
  };
  const result = completeAnswer(
    "Lost or stolen devices must be reported within 1 hour, as explained in Section 11.",
    "How soon must a lost laptop be reported?",
    [pointer, devices],
    [1],
  );
  assert.match(result.answer, /5000/);
});

test("a garbled Singapore answer is replaced by the voucher amount", () => {
  const result = completeAnswer(
    "The Singapore office provides a monthly meal letterr voucher instead.",
    "What does the Singapore office provide instead of a cafeteria?",
    [singapore],
    [1],
  );
  assert.match(result.answer, /200 USD/);
});

test("a neighboring section with a different rule is left out", () => {
  const review = {
    doc_id: "all-employee-handbook",
    section: "19.8 Post-Incident Review",
    number: "19.8",
    text: "A post-incident review must be completed within 5 working days of the incident.",
  };
  const equipment = {
    doc_id: "all-employee-handbook",
    section: "9.7 Returning Equipment",
    number: "9.7",
    text: "Company equipment must be returned within 5 working days, using the prepaid return box.",
  };
  const result = completeAnswer(
    "A post-incident review must be completed within 5 working days.",
    "Within how many working days must a post-incident review be written?",
    [equipment, review],
    [2],
  );
  assert.match(result.answer, /post-incident review/);
  assert.doesNotMatch(result.answer, /return box/);
  assert.equal(result.indexes.includes(0), false);
});

test("a FAQ citation moves to the numbered subsection that states the same fact", () => {
  const result = completeAnswer(
    "A lost laptop must be reported within 1 hour. An accident must be reported within 24 hours.",
    "How long do I have to report a lost laptop, and how long to report an accident?",
    [faq, devices, accidents],
    [1, 3],
  );
  assert.ok(result.indexes.includes(1));
  assert.ok(result.indexes.includes(2));
  assert.equal(result.indexes.includes(0), false);
});
});
