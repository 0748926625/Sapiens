# Firestore Security Specification

## 1. Data Invariants
1. **Identity Isolation (`uid == trainerId`)**: A `TrainerPublicProfile` at `/trainerProfiles/{trainerId}` and `TrainerPrivateInfo` at `/trainerPrivateInfo/{trainerId}` can only be created, updated, or deleted by the verified Google user whose `request.auth.uid == trainerId` and `request.auth.token.email_verified == true`.
2. **PII Split Isolation**: `/trainerProfiles/{trainerId}` contains strictly public showcase fields (`uid`, `displayName`, `headline`, `formationTitle`, `subjects`, `bio`, `photoUrl`, `videos`, `createdAt`, `updatedAt`) and never stores emails or phone numbers. Email and private contact information live exclusively in `/trainerPrivateInfo/{trainerId}`, which is strictly readable and writable only by the owner.
3. **Immutable Ownership & Timestamps**: `uid` and `createdAt` cannot be modified after creation (`createdAt == request.time` on create; `updatedAt == request.time` on create and update).
4. **Bounded Payloads**: `displayName` (`2..50`), `headline` (`<= 120`), `formationTitle` (`<= 100`), `bio` (`<= 800`), `photoUrl` (`<= 1024`, HTTPS only), `subjects` (`<= 6`), `videos` (`<= 8`), `email` (`<= 160`), `contactInfo` (`<= 140`).

## 2. Dirty Dozen Payloads (Must All Return PERMISSION_DENIED)
1. Unauthenticated write to `/trainerProfiles/abc`
2. Authenticated write to `/trainerProfiles/otherUid` (`uid != request.auth.uid`)
3. Unverified email (`email_verified: false`) attempting create/update on `/trainerProfiles/{uid}`
4. Shadow field injection (`isAdmin: true` or `role: "admin"`) on create or update
5. Oversized `trainerId` path (>128 chars) or invalid characters (`../foo`)
6. Oversized `displayName` (>50 chars) or 1-char `displayName`
7. Client-forged `createdAt` or `updatedAt` timestamp (`!= request.time`)
8. Mutating `uid` or `createdAt` during an `update`
9. Oversized `subjects` array (>6 items) or `videos` array (>8 items)
10. Non-HTTPS `photoUrl` (e.g., `javascript:alert(1)` or huge base64 >1024 chars)
11. Cross-user write on `/trainerPrivateInfo/{otherUid}`
12. Cross-user read/list on `/trainerPrivateInfo/{otherUid}`
13. Unauthenticated or non-owner read/write on `/trainingSessions/{sessionId}`
14. Cross-trainer read/list/write on `/trainingSessions/{otherSessionId}/attendees/{attendeeId}`
15. Injecting shadow fields, mutating `teacherUid`/`sessionId`/`createdAt`, or exceeding `questions` (>15) or `remark` (>500) bounds on `TrainingAttendee`

## 3. Training Session & Attendee Invariants
1. **Strict Trainer Ownership (`teacherUid == request.auth.uid`)**: Only the verified Google trainer who owns the session can read, list, create, update, or delete `/trainingSessions/{sessionId}` and its `/attendees/{attendeeId}` subcollection (enforced via `get()` Master Gate on the parent session).
2. **No Learner PII in Firestore**: `TrainingAttendee` stores display names (`studentName`, max 50 chars) and learning activity metrics only—never emails or phone numbers.
3. **Immutable Ownership & Timestamps**: `teacherUid`, `sessionId`, `participantId`, and `createdAt` cannot be modified after creation (`createdAt == request.time` on create; `updatedAt == request.time` on create and update).
4. **Bounded Payloads**: `courseTitle` (`1..80`), `teacherName` (`1..50`), `studentName` (`1..50`), `groupName` (`<= 40`), `questions` (`<= 15`, items `<= 220`), `grade` (`<= 32`), `remark` (`<= 500`), `rating` (`1..5` or null), `ratingComment` (`<= 350`).

