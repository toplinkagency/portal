/* TLA Events — gerador de rondas em horário de Brasília.
 * Faz apenas aritmética de calendário local, sem usar o fuso do computador.
 * Na gravação, admin.html converte cada horário local para UTC pelo fuso IANA.
 */
(function (root) {
  "use strict";

  const MAX_ROUNDS = 20;
  const MIN_CAPACITY = 1;
  const MAX_CAPACITY = 8;

  function integerBetween(value, min, max, label) {
    const number = Number(value);
    if (!Number.isInteger(number) || number < min || number > max) {
      throw new Error(label + " deve estar entre " + min + " e " + max + ".");
    }
    return number;
  }

  function parseLocalDateTime(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value || "");
    if (!match) {
      throw new Error("Indique uma data e hora inicial válidas (Brasília).");
    }
    const [year, month, day, hour, minute] = match.slice(1).map(Number);
    const instant = Date.UTC(year, month - 1, day, hour, minute);
    const date = new Date(instant);
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day ||
      date.getUTCHours() !== hour ||
      date.getUTCMinutes() !== minute
    ) {
      throw new Error("A data ou a hora indicada não existe.");
    }
    return instant;
  }

  function addMinutes(localDateTime, minutes) {
    const amount = Number(minutes);
    if (!Number.isSafeInteger(amount) || !Number.isSafeInteger(amount * 60000)) {
      throw new Error("Intervalo inválido.");
    }
    return new Date(parseLocalDateTime(localDateTime) + amount * 60000)
      .toISOString()
      .slice(0, 16);
  }

  function validateAllocation(values) {
    const tla = integerBetween(values.tla, 0, 8, "Vagas TLA");
    const sponsor = integerBetween(values.sponsor, 0, 8, "Vagas Sponsor");
    const publicSlots = integerBetween(values.publicSlots, 0, 8, "Vagas Público");
    const total = tla + sponsor + publicSlots;

    if (total < MIN_CAPACITY || total > MAX_CAPACITY) {
      throw new Error(
        "A soma das vagas por grupo deve estar entre 1 e 8, definida pelo administrador."
      );
    }
    return { tla, sponsor, publicSlots, total };
  }

  function generateSchedule(options) {
    if (!options) throw new Error("Indique os dados de geração.");
    const count = integerBetween(options.count, 1, MAX_ROUNDS, "Número de rondas");
    const intervalMinutes = integerBetween(
      options.intervalMinutes, 1, 240, "Intervalo em minutos"
    );
    const firstStart = options.firstStart;
    parseLocalDateTime(firstStart);
    const allocation = validateAllocation(options);

    const rounds = Array.from({ length: count }, (_, index) => ({
      start: addMinutes(firstStart, index * intervalMinutes),
      tla: allocation.tla,
      sponsor: allocation.sponsor,
      publicSlots: allocation.publicSlots
    }));

    if (options.eventDate) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(options.eventDate)) {
        throw new Error("Data do evento inválida.");
      }
      const earliestDay = options.eventDate;
      const latestDay = addMinutes(earliestDay + "T00:00", 2 * 24 * 60).slice(0, 10);
      if (
        rounds[0].start.slice(0, 10) < earliestDay ||
        rounds[rounds.length - 1].start.slice(0, 10) > latestDay
      ) {
        throw new Error(
          "Os horários devem ficar entre a data do evento e os dois dias seguintes. " +
          "Reduza o intervalo ou antecipe o primeiro horário."
        );
      }
    }

    return rounds;
  }

  const api = Object.freeze({
    MAX_ROUNDS, MIN_CAPACITY, MAX_CAPACITY,
    addMinutes,
    validateAllocation,
    generateSchedule
  });

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) root.TLA_RoundBuilder = api;
})(typeof window !== "undefined" ? window : globalThis);
