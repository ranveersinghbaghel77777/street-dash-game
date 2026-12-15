import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
const rulesText = fs.readFileSync(rulesPath, 'utf8');
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8')) as {
  entities: Record<string, { required: string[]; properties: Record<string, unknown> }>;
  firestore: Record<string, { schema: string }>;
};

describe('Firestore Security Rules & Eight-Pillar Invariants', () => {
  it('enforces Pillar 0 global default-deny safety net', () => {
    assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
    assert.doesNotMatch(rulesText, /allow\s+(read|write)\s*:\s*if\s+true\b/);
  });

  it('requires verified Google email and binds bootstrapped owner email exclusively', () => {
    assert.match(rulesText, /request\.auth\.token\.email_verified == true/);
    assert.match(rulesText, /request\.auth\.token\.email == 'ranveersinghbaghel77777@gmail\.com'/);
  });

  it('prevents client privilege escalation by locking /admins to read-only self check', () => {
    assert.match(
      rulesText,
      /match \/admins\/\{adminUid\}\s*\{[\s\S]*?allow get: if isSignedIn\(\) && isValidId\(adminUid\) && request\.auth\.uid == adminUid;[\s\S]*?allow list, create, update, delete: if false;/
    );
  });

  it('isolates /users PII from other players and enforces immutable identity + server timestamps', () => {
    assert.match(rulesText, /match \/users\/\{userId\}/);
    assert.match(rulesText, /allow get: if isSignedIn\(\) && isValidId\(userId\) && \(isOwner\(userId\) \|\| isAdmin\(\)\);/);
    assert.match(rulesText, /allow list: if isAdmin\(\);/);
    assert.match(rulesText, /data\.email == request\.auth\.token\.email/);
    assert.match(rulesText, /incoming\(\)\.uid == existing\(\)\.uid/);
    assert.match(rulesText, /incoming\(\)\.email == existing\(\)\.email/);
    assert.match(rulesText, /incoming\(\)\.createdAt == existing\(\)\.createdAt/);
    assert.match(rulesText, /incoming\(\)\.updatedAt == request\.time/);
  });

  it('enforces anti-cheat numeric bounds, valid skins, and daily rewarded-ad cap of 5', () => {
    assert.match(rulesText, /data\.bestScore is int && data\.bestScore >= 0 && data\.bestScore <= 50000000/);
    assert.match(rulesText, /data\.totalCoins is int && data\.totalCoins >= 0 && data\.totalCoins <= 5000000/);
    assert.match(rulesText, /data\.rewardAdClaimsToday is int && data\.rewardAdClaimsToday >= 0 && data\.rewardAdClaimsToday <= 5/);
    assert.match(rulesText, /data\.selectedSkinId in data\.ownedSkins/);
  });

  it('keeps /leaderboard free of PII and enforces global consistency via user profile existence', () => {
    const lbSchema = blueprint.entities.LeaderboardEntry;
    assert.ok(lbSchema, 'LeaderboardEntry schema must exist');
    assert.equal('email' in lbSchema.properties, false, 'Leaderboard must never contain email PII');
    assert.match(
      rulesText,
      /match \/leaderboard\/\{userId\}[\s\S]*?exists\(\/databases\/\$\(database\)\/documents\/users\/\$\(userId\)\)/
    );
  });

  it('routes /feedback strictly to owner inbox with immutable author and admin-only triage', () => {
    assert.match(
      rulesText,
      /match \/feedback\/\{feedbackId\}[\s\S]*?incoming\(\)\.authorUid == request\.auth\.uid[\s\S]*?incoming\(\)\.authorEmail == request\.auth\.token\.email[\s\S]*?incoming\(\)\.status == 'new'[\s\S]*?incoming\(\)\.ownerNote == ''/
    );
    assert.match(
      rulesText,
      /match \/feedback\/\{feedbackId\}[\s\S]*?allow update:[\s\S]*?isAdmin\(\)[\s\S]*?affectedKeys\(\)\.hasOnly\(\[\s*'status',\s*'ownerNote',\s*'updatedAt'\s*\]\)/
    );
  });

  it('matches every required PlayerProfile blueprint field in firestore.rules hasAll/hasOnly', () => {
    const required = blueprint.entities.PlayerProfile.required;
    for (const field of required) {
      assert.ok(
        rulesText.includes(`'${field}'`),
        `Expected PlayerProfile field '${field}' to be validated in firestore.rules`
      );
    }
  });
});
