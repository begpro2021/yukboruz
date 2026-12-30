import type { ErrorRequestHandler } from "express";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export const errorHandler: ErrorRequestHandler = (error, request, response, _next) => {
  if (error instanceof ZodError) {
    response.status(400).json({
      error: "Kiritilgan ma'lumotlarni tekshiring.",
      details: error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
    });
    return;
  }

  if (error instanceof HttpError) {
    response.status(error.status).json({ error: error.message });
    return;
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    response.status(409).json({ error: "Bu ma'lumot allaqachon mavjud." });
    return;
  }

  // Ikki so'rov bir vaqtda bir narsani o'zgartirmoqchi bo'ldi, baza birini orqaga qaytardi.
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
    response.status(409).json({ error: "Ma'lumot shu payt boshqa so'rovda o'zgardi. Qayta urinib ko'ring." });
    return;
  }

  // Buzuq JSON yoki juda katta so'rov: express buni status bilan beradi.
  if (error?.status >= 400 && error?.status < 500) {
    response.status(error.status).json({ error: "So'rov noto'g'ri tuzilgan." });
    return;
  }

  // So'rov tanasi yozilmaydi: unda parol bo'lishi mumkin.
  console.error(`${request.method} ${request.baseUrl}${request.path}`, error);
  response.status(500).json({ error: "Serverda kutilmagan xatolik yuz berdi." });
};
