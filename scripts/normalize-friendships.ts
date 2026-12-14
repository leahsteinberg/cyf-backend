/**
 * One-time cleanup before adding @@unique([userId1, userId2]) to Friendship.
 *
 * createFriendship now stores each pair in canonical order (smaller id first). Existing
 * rows may be in either order, and may contain duplicates or self-friendships. This
 * script fixes that so the unique constraint can be applied.
 *
 *   node scripts/normalize-friendships.ts           # dry run: report only, changes nothing
 *   node scripts/normalize-friendships.ts --apply   # make the changes, in one transaction
 *
 * Runs against DATABASE_URL from .env. Ids are compared with COLLATE "C" (byte order)
 * so the database agrees with JavaScript's `<`, which createFriendship uses.
 */
import 'dotenv/config';
import { PrismaClient } from '../generated/prisma/index.js';

const apply = process.argv.includes('--apply');
const prisma = new PrismaClient();

const count = async (sql: string): Promise<number> => {
    const rows = await prisma.$queryRawUnsafe<{ n: bigint }[]>(sql);
    return Number(rows[0]?.n ?? 0);
};

const report = async (label: string) => {
    const total = await count(`SELECT count(*) AS n FROM "friendship"`);
    const selfRows = await count(`SELECT count(*) AS n FROM "friendship" WHERE "userId1" = "userId2"`);
    const reversed = await count(
        `SELECT count(*) AS n FROM "friendship" WHERE "userId1" COLLATE "C" > "userId2" COLLATE "C"`);
    const duplicates = await count(`
        SELECT count(*) AS n FROM (
            SELECT row_number() OVER (
                PARTITION BY LEAST("userId1" COLLATE "C", "userId2" COLLATE "C"),
                             GREATEST("userId1" COLLATE "C", "userId2" COLLATE "C")
                ORDER BY "id") AS rn
            FROM "friendship"
        ) d WHERE d.rn > 1`);

    console.log(`\n${label}`);
    console.log(`  total rows:                         ${total}`);
    console.log(`  self-friendships (will be deleted): ${selfRows}`);
    console.log(`  extra copies of a pair (deleted):   ${duplicates}`);
    console.log(`  reversed order (will be swapped):   ${reversed}`);
    return selfRows + duplicates + reversed;
};

const main = async () => {
    const problems = await report('Before');

    if (!apply) {
        console.log(problems === 0
            ? '\nNothing to fix. Safe to run `npx prisma db push`.'
            : '\nDry run: nothing changed. Re-run with --apply to fix.');
        return;
    }
    if (problems === 0) {
        console.log('\nNothing to fix.');
        return;
    }

    await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`DELETE FROM "friendship" WHERE "userId1" = "userId2"`);

        // Keep the oldest-id row of each pair (in either order), delete the rest.
        await tx.$executeRawUnsafe(`
            DELETE FROM "friendship" f
            USING (
                SELECT "id", row_number() OVER (
                    PARTITION BY LEAST("userId1" COLLATE "C", "userId2" COLLATE "C"),
                                 GREATEST("userId1" COLLATE "C", "userId2" COLLATE "C")
                    ORDER BY "id") AS rn
                FROM "friendship"
            ) d
            WHERE f."id" = d."id" AND d.rn > 1`);

        // Postgres evaluates the right-hand sides with the old values, so this swaps.
        await tx.$executeRawUnsafe(`
            UPDATE "friendship"
            SET "userId1" = "userId2", "userId2" = "userId1"
            WHERE "userId1" COLLATE "C" > "userId2" COLLATE "C"`);
    });

    const remaining = await report('After');
    console.log(remaining === 0
        ? '\nDone. Now run `npx prisma db push`.'
        : '\nSomething is still off; do not run db push yet.');
};

main()
    .catch((error) => {
        console.error(error);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
