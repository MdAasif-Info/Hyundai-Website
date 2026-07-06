import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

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
  filePath: string;
  vehicleId: string;
  question: string;
  answer: string;
};

const artifactDirectory = path.resolve('server/pilots');
const placeholderPatterns = [
  /\$\s*[Xx]{1,3}(?:,[Xx]{3})+/,
  /\b[Xx]{2,}(?:,[Xx]{2,})*\b/,
  /\{\{[^}]+\}\}/,
  /<[^>]+>/,
];

function isPlaceholderAnswer(answer: string) {
  return placeholderPatterns.some((pattern) => pattern.test(answer));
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
        continue;
      }

      issues.push({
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
  console.log(`Validated ${artifactFiles.length} vehicle-detail artifact files. No placeholder FAQ answers found.`);
} else {
  console.error(`Found ${issues.length} placeholder FAQ answer issue(s):`);
  for (const issue of issues) {
    console.error(`- ${path.relative(process.cwd(), issue.filePath)} :: ${issue.vehicleId}`);
    console.error(`  Question: ${issue.question}`);
    console.error(`  Answer: ${issue.answer}`);
  }

  process.exitCode = 1;
}