import { Prisma, PrismaClient } from "@prisma/client";

const base = new PrismaClient();

// Neon bo'sh turgan bazani uxlatib, ulanishlarni uzadi. Prisma uzilganini o'zi tashlamaydi: keyingi so'rovlar ham P1017 oladi.
// Shuning uchun ulanishlar yangilanadi va o'qish qaytadan yuboriladi. Yozish takrorlanmaydi: u uzilishdan oldin bajarilgan
// bo'lishi mumkin. Har so'rov o'qishdan boshlangani uchun yozishga yangi ulanish yetib keladi.
const reads = new Set(["findUnique", "findUniqueOrThrow", "findFirst", "findFirstOrThrow", "findMany", "count", "aggregate", "groupBy"]);
let generation = 0;
let renewed: Promise<void> = Promise.resolve();

function renew(seen: number) {
  if (seen === generation) {
    generation += 1;
    renewed = base.$disconnect();
  }
  return renewed;
}

const lostConnection = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P1017";

export const prisma = base.$extends({
  query: {
    async $allOperations({ operation, args, query }) {
      const seen = generation;
      try {
        return await query(args);
      } catch (error) {
        if (!lostConnection(error)) throw error;
        await renew(seen);
        if (!reads.has(operation)) throw error;
        return query(args);
      }
    },
  },
}) as unknown as PrismaClient;
