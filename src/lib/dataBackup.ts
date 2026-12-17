import type { Match, SavedTeam } from "./types";

export interface LocalDataBackup {
  format: "gully-cricket-scorer-backup";
  version: 1;
  exportedAt: string;
  data: {
    teams: SavedTeam[];
    matches: Match[];
    activeMatchId: string | null;
  };
}

type LocalData = LocalDataBackup["data"];

export function createBackup(data: LocalData, exportedAt = new Date()): string {
  const backup: LocalDataBackup = {
    format: "gully-cricket-scorer-backup",
    version: 1,
    exportedAt: exportedAt.toISOString(),
    data,
  };
  return JSON.stringify(backup, null, 2);
}

export function parseBackup(contents: string): LocalDataBackup {
  let value: unknown;
  try {
    value = JSON.parse(contents);
  } catch {
    throw new Error("This file is not valid JSON.");
  }

  if (
    !isRecord(value) ||
    value["format"] !== "gully-cricket-scorer-backup" ||
    value["version"] !== 1 ||
    typeof value["exportedAt"] !== "string" ||
    !isRecord(value["data"])
  ) {
    throw new Error("This is not a Gully Cricket Scorer backup file.");
  }

  const data = value["data"];
  const teams = data["teams"];
  const matches = data["matches"];
  const activeMatchId = data["activeMatchId"];
  if (
    !Array.isArray(teams) ||
    !teams.every(isSavedTeam) ||
    !Array.isArray(matches) ||
    !matches.every(isMatch) ||
    (activeMatchId !== null && typeof activeMatchId !== "string")
  ) {
    throw new Error("The backup contains incomplete or invalid match data.");
  }

  const safeActiveMatchId =
    typeof activeMatchId === "string" &&
    matches.some((match) => match.id === activeMatchId && match.status === "in_progress")
      ? activeMatchId
      : null;

  return {
    format: "gully-cricket-scorer-backup",
    version: 1,
    exportedAt: value["exportedAt"],
    data: { teams, matches, activeMatchId: safeActiveMatchId },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function hasOptionalString(record: Record<string, unknown>, key: string): boolean {
  return !(key in record) || typeof record[key] === "string";
}

function isPlayer(value: unknown): boolean {
  return isRecord(value) && isString(value["id"]) && isString(value["name"]) && hasOptionalString(value, "photo");
}

function isSavedTeam(value: unknown): value is SavedTeam {
  return (
    isRecord(value) &&
    isString(value["id"]) &&
    isString(value["name"]) &&
    Array.isArray(value["players"]) &&
    value["players"].every(isPlayer) &&
    isFiniteNumber(value["createdAt"]) &&
    isFiniteNumber(value["updatedAt"])
  );
}

function isTeamSquad(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value["name"]) &&
    Array.isArray(value["players"]) &&
    value["players"].every(isPlayer) &&
    hasOptionalString(value, "sourceTeamId") &&
    hasOptionalString(value, "captainId") &&
    hasOptionalString(value, "wicketkeeperId")
  );
}

function isBall(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const wicket = value["wicket"];
  return (
    isString(value["id"]) &&
    isFiniteNumber(value["runs"]) &&
    isFiniteNumber(value["extraRuns"]) &&
    typeof value["isLegal"] === "boolean" &&
    typeof value["isFreeHit"] === "boolean" &&
    isString(value["batsmanOnStrike"]) &&
    isString(value["bowlerId"]) &&
    isFiniteNumber(value["overNumber"]) &&
    isFiniteNumber(value["ballInOver"]) &&
    isString(value["commentary"]) &&
    typeof value["swapEnds"] === "boolean" &&
    hasOptionalString(value, "nonStriker") &&
    (wicket === undefined || (isRecord(wicket) && isString(wicket["type"]) && isString(wicket["outBatsmanId"])))
  );
}

function isStatRecord(value: unknown, requiredNumbers: string[]): boolean {
  return (
    isRecord(value) &&
    isString(value["playerId"]) &&
    requiredNumbers.every((key) => isFiniteNumber(value[key]))
  );
}

function isInnings(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const extras = value["extras"];
  const histories = value["oversBowledByBowlerHistory"];
  const bowlerOverCount = value["bowlerOverCount"];
  return (
    (value["battingTeamIndex"] === 0 || value["battingTeamIndex"] === 1) &&
    (value["bowlingTeamIndex"] === 0 || value["bowlingTeamIndex"] === 1) &&
    Array.isArray(value["balls"]) &&
    value["balls"].every(isBall) &&
    isRecord(value["batters"]) &&
    Object.values(value["batters"]).every((stat) =>
      isStatRecord(stat, ["runs", "balls", "fours", "sixes", "order"]),
    ) &&
    isRecord(value["bowlers"]) &&
    Object.values(value["bowlers"]).every((stat) =>
      isStatRecord(stat, ["ballsBowled", "runsConceded", "wickets", "dots", "fours", "sixes", "wides", "noBalls", "maidens"]),
    ) &&
    isRecord(value["fielding"]) &&
    Object.values(value["fielding"]).every((stat) => isStatRecord(stat, ["catches", "runouts", "stumpings"])) &&
    Array.isArray(value["fallOfWickets"]) &&
    Array.isArray(value["battingOrder"]) &&
    value["battingOrder"].every(isString) &&
    isRecord(extras) &&
    ["wides", "noBalls", "byes", "legByes", "penalty"].every((key) => isFiniteNumber(extras[key])) &&
    isFiniteNumber(value["totalRuns"]) &&
    isFiniteNumber(value["totalWickets"]) &&
    isFiniteNumber(value["legalBalls"]) &&
    typeof value["freeHitNext"] === "boolean" &&
    Array.isArray(histories) &&
    histories.every((entry) => isRecord(entry) && isString(entry["bowlerId"]) && isFiniteNumber(entry["legalBalls"])) &&
    isRecord(bowlerOverCount) &&
    Object.values(bowlerOverCount).every(isFiniteNumber) &&
    typeof value["done"] === "boolean"
  );
}

function isMatch(value: unknown): value is Match {
  if (!isRecord(value)) return false;
  const settings = value["settings"];
  const rules = value["rules"];
  const teams = value["teams"];
  const innings = value["innings"];
  return (
    isString(value["id"]) &&
    isFiniteNumber(value["createdAt"]) &&
    isFiniteNumber(value["updatedAt"]) &&
    (value["status"] === "in_progress" || value["status"] === "completed" || value["status"] === "quit") &&
    isRecord(settings) &&
    ["overs", "players", "series", "matchIndexInSeries"].every((key) => isFiniteNumber(settings[key])) &&
    isRecord(rules) &&
    ["freeHitAfterNoBall", "miniCheck", "tipAndRun", "oneHandOneBounce", "lastBallFreeHit", "nonStriker", "retiredCanReturn", "singlePersonCanBat", "relluKattaEnabled"].every((key) => typeof rules[key] === "boolean") &&
    isFiniteNumber(rules["wideRuns"]) &&
    isFiniteNumber(rules["noBallRuns"]) &&
    (rules["overLimit"] === null || isFiniteNumber(rules["overLimit"])) &&
    Array.isArray(teams) &&
    teams.length === 2 &&
    teams.every(isTeamSquad) &&
    Array.isArray(innings) &&
    innings.length === 2 &&
    innings.every(isInnings) &&
    (value["currentInningsIndex"] === 0 || value["currentInningsIndex"] === 1) &&
    hasOptionalString(value, "resultText") &&
    hasOptionalString(value, "manOfTheMatchId") &&
    hasOptionalString(value, "manOfTheMatchTeamIndex") === false || false
  );
}