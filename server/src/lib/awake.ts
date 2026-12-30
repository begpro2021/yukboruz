/**
 * Render bepul serverni 15 daqiqa so'rov kelmasa uxlatib qo'yadi, keyin birinchi odam yarim daqiqadan ko'p kutadi.
 * Shuning uchun server o'zining ochiq manziliga o'zi so'rov yuborib turadi. Oraliq 7 daqiqa: bitta so'rov yetib
 * bormasa ham 15 daqiqa to'lmaydi. /health bazaga tegmaydi, aks holda Neon'ning bepul soatlari tugab qolardi.
 */
export function stayAwake(url: string, everyMs = 7 * 60 * 1000): NodeJS.Timeout {
  const ping = async () => {
    try {
      const response = await fetch(`${url}/api/v1/health`, { signal: AbortSignal.timeout(30_000) });
      await response.arrayBuffer();
    } catch (error) {
      console.error("Server o'ziga so'rov yubora olmadi:", error instanceof Error ? error.message : error);
    }
  };
  // unref: server to'xtayotganda bu taymer uni ushlab turmaydi.
  return setInterval(() => void ping(), everyMs).unref();
}
