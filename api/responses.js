// Vercel Serverless Function for handling questionnaire responses
import { createConnection } from 'mysql2/promise';

export default async function handler(req, res) {
  // Enable CORS
  res.setHeader('Access-Control-Allow-Credentials', true);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
  );

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  if (req.method === 'POST') {
    try {
      const data = req.body;
      
      // For now, just return success
      // Database connection will be added when user provides DATABASE_URL
      console.log('Received questionnaire response:', data);
      
      res.status(200).json({ 
        success: true, 
        message: 'Response received successfully',
        id: Date.now()
      });
    } catch (error) {
      console.error('Error processing response:', error);
      res.status(500).json({ error: 'Failed to process response' });
    }
  } else {
    res.status(405).json({ error: 'Method not allowed' });
  }
}

