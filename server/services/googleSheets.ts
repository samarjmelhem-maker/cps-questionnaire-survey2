import { google } from 'googleapis';
import { getDb } from '../db';
import { responses } from '../../drizzle/schema';
import { eq } from 'drizzle-orm';

// Google Sheets configuration
// You'll need to set these environment variables:
// - GOOGLE_SHEETS_CLIENT_EMAIL
// - GOOGLE_SHEETS_PRIVATE_KEY
// - GOOGLE_SHEETS_JORDAN_ID
// - GOOGLE_SHEETS_UAE_ID
// - GOOGLE_SHEETS_KSA_ID
// - GOOGLE_SHEETS_ALGERIA_ID

const SHEET_IDS = {
  jordan: process.env.GOOGLE_SHEETS_JORDAN_ID || '',
  uae: process.env.GOOGLE_SHEETS_UAE_ID || '',
  ksa: process.env.GOOGLE_SHEETS_KSA_ID || '',
  algeria: process.env.GOOGLE_SHEETS_ALGERIA_ID || ''
};

// Initialize Google Sheets API
function getGoogleSheetsClient() {
  const clientEmail = process.env.GOOGLE_SHEETS_CLIENT_EMAIL;
  const privateKey = process.env.GOOGLE_SHEETS_PRIVATE_KEY?.replace(/\\n/g, '\n');

  if (!clientEmail || !privateKey) {
    console.warn('[Google Sheets] Missing credentials. Set GOOGLE_SHEETS_CLIENT_EMAIL and GOOGLE_SHEETS_PRIVATE_KEY');
    return null;
  }

  const auth = new google.auth.JWT({
    email: clientEmail,
    key: privateKey,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });

  return google.sheets({ version: 'v4', auth });
}

// Column headers for the spreadsheet
const HEADERS = [
  'Entry Number',
  'Timestamp',
  'Country',
  'City/Location',
  'Environment',
  'Pharmacy Type',
  'Position',
  'Gender',
  'Years of Practice',
  'Qualification',
  'Confidence Level',
  'Received Training',
  'Knowledge Level',
  // Likert responses (14 items)
  'Likert 1', 'Likert 2', 'Likert 3', 'Likert 4', 'Likert 5', 'Likert 6', 'Likert 7',
  'Likert 8', 'Likert 9', 'Likert 10', 'Likert 11', 'Likert 12', 'Likert 13', 'Likert 14',
  'Provides Digital Services',
  'Digital Consultation %',
  'Digital Tools',
  'Pharmacy Readiness',
  'Barriers',
  'Training Needs',
  'Additional Support',
  'Digital Collaborations',
  'IP Address',
  'Synced At'
];

// Initialize spreadsheet with headers
export async function initializeSpreadsheet(country: string) {
  const sheets = getGoogleSheetsClient();
  if (!sheets) return false;

  const spreadsheetId = SHEET_IDS[country as keyof typeof SHEET_IDS];
  if (!spreadsheetId) {
    console.warn(`[Google Sheets] No spreadsheet ID configured for ${country}`);
    return false;
  }

  try {
    // Check if headers exist
    const response = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: 'A1:AK1',
    });

    if (!response.data.values || response.data.values.length === 0) {
      // Add headers
      await sheets.spreadsheets.values.update({
        spreadsheetId,
        range: 'A1',
        valueInputOption: 'RAW',
        requestBody: {
          values: [HEADERS],
        },
      });
      console.log(`[Google Sheets] Headers initialized for ${country}`);
    }

    return true;
  } catch (error) {
    console.error(`[Google Sheets] Error initializing spreadsheet for ${country}:`, error);
    return false;
  }
}

// Sync a single response to Google Sheets
export async function syncResponseToGoogleSheets(responseId: number) {
  const db = await getDb();
  if (!db) {
    console.warn('[Google Sheets] Database not available');
    return false;
  }

  const sheets = getGoogleSheetsClient();
  if (!sheets) {
    console.warn('[Google Sheets] Google Sheets client not available');
    return false;
  }

  try {
    // Get the response from database
    const [response] = await db
      .select()
      .from(responses)
      .where(eq(responses.id, responseId))
      .limit(1);

    if (!response) {
      console.warn(`[Google Sheets] Response ${responseId} not found`);
      return false;
    }

    const spreadsheetId = SHEET_IDS[response.country as keyof typeof SHEET_IDS];
    if (!spreadsheetId) {
      console.warn(`[Google Sheets] No spreadsheet ID for ${response.country}`);
      return false;
    }

    // Parse JSON fields
    const likertResponses = JSON.parse(response.likertResponses as string || '[]');
    const digitalTools = JSON.parse(response.digitalTools as string || '[]');
    const barriers = JSON.parse(response.barriers as string || '[]');
    const trainingNeeds = JSON.parse(response.trainingNeeds as string || '[]');

    // Prepare row data
    const rowData = [
      response.entryNumber,
      response.submittedAt?.toISOString() || '',
      response.country,
      response.city || '',
      response.environment || '',
      response.pharmacyType || '',
      response.position || '',
      response.gender || '',
      response.yearsOfPractice || '',
      response.qualification || '',
      response.confidenceLevel || '',
      response.receivedTraining || '',
      response.knowledgeLevel || '',
      // Likert responses (14 items)
      ...Array(14).fill('').map((_, idx) => likertResponses[idx] || ''),
      response.providesDigitalServices || '',
      response.digitalConsultationPercentage || '',
      digitalTools.join(', '),
      response.pharmacyReadiness || '',
      barriers.join(', '),
      trainingNeeds.join(', '),
      response.additionalSupport || '',
      response.digitalCollaborations || '',
      response.ipAddress || '',
      new Date().toISOString()
    ];

    // Append the row
    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: 'A:AK',
      valueInputOption: 'RAW',
      requestBody: {
        values: [rowData],
      },
    });

    // Update sync status in database
    await db
      .update(responses)
      .set({
        syncedToGoogleSheets: true,
        googleSheetsSyncedAt: new Date(),
      })
      .where(eq(responses.id, responseId));

    console.log(`[Google Sheets] Synced response ${responseId} for ${response.country}`);
    return true;
  } catch (error) {
    console.error(`[Google Sheets] Error syncing response ${responseId}:`, error);
    return false;
  }
}

// Sync all unsynced responses for a country
export async function syncAllUnsyncedResponses(country: string) {
  const db = await getDb();
  if (!db) {
    console.warn('[Google Sheets] Database not available');
    return 0;
  }

  try {
    const unsyncedResponses = await db
      .select()
      .from(responses)
      .where(eq(responses.country, country as any));

    let syncedCount = 0;
    for (const response of unsyncedResponses) {
      if (!response.syncedToGoogleSheets) {
        const success = await syncResponseToGoogleSheets(response.id);
        if (success) syncedCount++;
      }
    }

    console.log(`[Google Sheets] Synced ${syncedCount} responses for ${country}`);
    return syncedCount;
  } catch (error) {
    console.error(`[Google Sheets] Error syncing responses for ${country}:`, error);
    return 0;
  }
}

// Export response data to CSV format (backup option)
export async function exportToCSV(country: string): Promise<string> {
  const db = await getDb();
  if (!db) throw new Error('Database not available');

  const allResponses = await db
    .select()
    .from(responses)
    .where(eq(responses.country, country as any));

  // Create CSV header
  let csv = HEADERS.join(',') + '\n';

  // Add data rows
  for (const response of allResponses) {
    const likertResponses = JSON.parse(response.likertResponses as string || '[]');
    const digitalTools = JSON.parse(response.digitalTools as string || '[]');
    const barriers = JSON.parse(response.barriers as string || '[]');
    const trainingNeeds = JSON.parse(response.trainingNeeds as string || '[]');

    const row = [
      response.entryNumber,
      response.submittedAt?.toISOString() || '',
      response.country,
      response.city || '',
      response.environment || '',
      response.pharmacyType || '',
      response.position || '',
      response.gender || '',
      response.yearsOfPractice || '',
      response.qualification || '',
      response.confidenceLevel || '',
      response.receivedTraining || '',
      response.knowledgeLevel || '',
      ...Array(14).fill('').map((_, idx) => likertResponses[idx] || ''),
      response.providesDigitalServices || '',
      response.digitalConsultationPercentage || '',
      `"${digitalTools.join(', ')}"`,
      response.pharmacyReadiness || '',
      `"${barriers.join(', ')}"`,
      `"${trainingNeeds.join(', ')}"`,
      `"${(response.additionalSupport || '').replace(/"/g, '""')}"`,
      `"${(response.digitalCollaborations || '').replace(/"/g, '""')}"`,
      response.ipAddress || '',
      response.googleSheetsSyncedAt?.toISOString() || ''
    ];

    csv += row.join(',') + '\n';
  }

  return csv;
}

