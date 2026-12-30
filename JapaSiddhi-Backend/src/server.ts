import http from 'http';
import dotenv from 'dotenv';

dotenv.config();

import app from './app';
import { initializeSocket } from './socket/socketServer';
import { initializeFirebase } from './firebase/firebase';
import { purgeDemoData } from './utils/demoData';
import { startNotificationReminderScheduler } from './modules/notification/notificationReminder.service';
import { startPanchangDailyScheduler } from './modules/festival/panchangDailyCache';
import { startFestivalCalendarSync } from './modules/festival/festivalCalendar';
import { startTopChantersScheduler } from './modules/japa/topChanters.service';
import { startCalendarTaskReminderScheduler } from './modules/calendarTask/calendarTask.reminder.service';
import { startShopifySyncScheduler } from './modules/shopify/shopify.service';
import { syncRecentRazorpayDonations, startRazorpayCatchUpScheduler } from './modules/payments/razorpay.service';
import { backfillTempleDonations, ensureTables } from './modules/templeReclaim/templeReclaim.service';
import { startDtdcTrackingScheduler } from './modules/orders/orderShipping.service';
import { startMinuteSchedulerLeader } from './database/minuteSchedulerLeader';

// ✅ Initialize Firebase Admin BEFORE starting the server
initializeFirebase();

const PORT = Number(process.env.PORT) || 5000;

const server = http.createServer(app);

// Keep-alive timeout > Render load balancer's 60s timeout to prevent 502 Bad Gateway under high load
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

// Initialize Socket.IO
initializeSocket(server);

server.listen(PORT, '0.0.0.0', async () => {
    // Warm up temple tables and credit any missed temple payments now, so the
    // first devotee opening Temple Reclaim doesn't pay for setup or backfill.
    void (async () => {
        try {
            await ensureTables();
            await backfillTempleDonations(0);
            try {
                // Read the saved counter. A full SUM of every japa session on
                // each restart was locking the database when instances came back.
                const japaRepository = (await import('./modules/japa/japa.repository')).default;
                await japaRepository.getGlobalJapaCount();
            } catch (error) {
                console.warn('[japa] Global counter read failed:', error);
            }
        } catch (error) {
            console.warn('[temple] Startup warm-up failed:', error);
        }
    })();
    await purgeDemoData();
    await syncRecentRazorpayDonations();
    startRazorpayCatchUpScheduler();
    await startMinuteSchedulerLeader();
    startNotificationReminderScheduler();
    startPanchangDailyScheduler();
    startFestivalCalendarSync();
    startTopChantersScheduler();
    startCalendarTaskReminderScheduler();
    try {
        startShopifySyncScheduler();
    } catch (error) {
        console.warn('[shopify] Could not start:', error);
    }
    try {
        startDtdcTrackingScheduler();
    } catch (error) {
        console.warn('[dtdc] Could not start tracking scheduler:', error);
    }
    console.log('========================================');
    console.log(`🚀 Japa Siddhi Backend Started`);
    console.log(`🌐 Port : ${PORT}`);
    console.log('========================================');
    console.log('🔌 Socket.IO Started');
    console.log('🔔 Notification reminders scheduled');
    console.log('🕉️  Panchangam daily cache scheduled (IST midnight)');
    console.log('🚚 DTDC tracking scheduler started');
    console.log('========================================');
});

process.on('SIGINT', () => {
    console.log('Server stopped.');
    process.exit(0);
});

process.on('SIGTERM', () => {
    console.log('Server terminated.');
    process.exit(0);
});