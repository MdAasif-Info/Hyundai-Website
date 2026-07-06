import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { vehicles } from '../../src/data/hyundaiData.ts';

type VehicleFaq = {
  question?: unknown;
  answer?: unknown;
};

type VehicleArtifact = {
  id?: unknown;
  faqs?: unknown;
};

type ArtifactDocument = {
  vehicles?: unknown;
};

type ValidationIssue = {
  kind: 'placeholder' | 'catalog-msrp-mismatch';
  filePath: string;
  vehicleId: string;
  question: string;
  answer: string;
  details?: string;
};

const artifactDirectory = path.resolve('server/pilots');
const catalogVehicleById = new Map(vehicles.map((vehicle) => [vehicle.id, vehicle]));
const placeholderPatterns = [
  /\$\s*[Xx]{1,3}(?:,[Xx]{3})+/,
  /\b[Xx]{2,}(?:,[Xx]{2,})*\b/,
  /\{\{[^}]+\}\}/,
  /<[^>]+>/,
];
const pricingCuePattern = /msrp|price|pricing|cost|starts? at|starting/i;
const currencyPattern = /\$\s*\d{1,3}(?:,\d{3})*(?:\.\d{2})?/g;
const msrpTolerance = 100;

function isPlaceholderAnswer(answer: string) {
  return placeholderPatterns.some((pattern) => pattern.test(answer));
}

function parseDollarValues(answer: string) {
  return Array.from(answer.matchAll(currencyPattern), (match) => Number(match[0].replace(/[$,\s]/g, ''))).filter(
    (value) => Number.isFinite(value),
  );
}

function hasCatalogMsrpMismatch(question: string, answer: string, vehicleId: string) {
  if (!pricingCuePattern.test(`${question} ${answer}`)) {
    return null;
  }

  const catalogVehicle = catalogVehicleById.get(vehicleId);
  if (!catalogVehicle) {
    return null;
  }

  const dollarValues = parseDollarValues(answer);
  if (dollarValues.length === 0) {
    return null;
  }

  const hasMatchingCatalogMsrp = dollarValues.some((value) => Math.abs(value - catalogVehicle.msrp) <= msrpTolerance);
  if (hasMatchingCatalogMsrp) {
    return null;
  }

  return `catalog MSRP ${catalogVehicle.msrp} not found within $${msrpTolerance} of extracted values ${dollarValues.join(', ')}`;
}

function toVehicleArtifacts(document: ArtifactDocument) {
  return Array.isArray(document.vehicles) ? (document.vehicles as VehicleArtifact[]) : [];
}

function toFaqs(vehicle: VehicleArtifact) {
  return Array.isArray(vehicle.faqs) ? (vehicle.faqs as VehicleFaq[]) : [];
}

async function collectArtifactFiles() {
  const entries = await readdir(artifactDirectory, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .map((entry) => path.join(artifactDirectory, entry.name));
}

async function findIssues(filePath: string) {
  const raw = await readFile(filePath, 'utf8');
  const document = JSON.parse(raw) as ArtifactDocument;
  const issues: ValidationIssue[] = [];

  for (const vehicle of toVehicleArtifacts(document)) {
    const vehicleId = typeof vehicle.id === 'string' ? vehicle.id : 'unknown-vehicle';
    for (const faq of toFaqs(vehicle)) {
      const question = typeof faq.question === 'string' ? faq.question : 'Unknown question';
      const answer = typeof faq.answer === 'string' ? faq.answer : '';
      if (!answer || !isPlaceholderAnswer(answer)) {
        const msrpMismatch = hasCatalogMsrpMismatch(question, answer, vehicleId);
        if (!msrpMismatch) {
          continue;
        }

        issues.push({
          kind: 'catalog-msrp-mismatch',
          filePath,
          vehicleId,
          question,
          answer,
          details: msrpMismatch,
        });
        continue;
      }

      issues.push({
        kind: 'placeholder',
        filePath,
        vehicleId,
        question,
        answer,
      });
    }
  }

  return issues;
}

const artifactFiles = await collectArtifactFiles();
const issues = (await Promise.all(artifactFiles.map(findIssues))).flat();

if (issues.length === 0) {
  console.log(
    `Validated ${artifactFiles.length} vehicle-detail artifact files. No placeholder or catalog MSRP FAQ issues found.`,
  );
} else {
  console.error(`Found ${issues.length} vehicle-detail FAQ issue(s):`);
  for (const issue of issues) {
    console.error(`- ${path.relative(process.cwd(), issue.filePath)} :: ${issue.vehicleId} :: ${issue.kind}`);
    console.error(`  Question: ${issue.question}`);
    console.error(`  Answer: ${issue.answer}`);
    if (issue.details) {
      console.error(`  Details: ${issue.details}`);
    }
  }

  process.exitCode = 1;
}