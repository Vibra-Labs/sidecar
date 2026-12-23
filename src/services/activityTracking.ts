import { db } from '../firebase';
import { doc, setDoc, getDoc, serverTimestamp } from 'firebase/firestore';

type ActivityCounts = Record<string, number>;

/** Activity counted in memory for one user before it is flushed to Firestore. */
interface PendingActivity {
  date: string;
  activities: ActivityCounts;
  totalActivities: number;
  lastActivity: Date;
}

class ActivityTrackingService {
  todayActivity: Record<string, PendingActivity>;
  lastFlush: number | null;

  constructor() {
    this.todayActivity = {};
    this.lastFlush = null;
  }

  /**
   * Track a user activity
   * @param userId - User ID
   * @param activityType - Type of activity (e.g., 'post_created', 'analysis_requested', 'post_scheduled')
   */
  async trackActivity(userId: string, activityType: string): Promise<void> {
    if (!userId || !activityType) {
      console.warn('Activity tracking: Missing userId or activityType');
      return;
    }

    try {
      const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD format

      // Initialize today's activity if not exists
      if (!this.todayActivity[userId]) {
        this.todayActivity[userId] = {
          date: today,
          activities: {},
          totalActivities: 0,
          lastActivity: new Date()
        };
      }

      // Update activity count
      if (!this.todayActivity[userId].activities[activityType]) {
        this.todayActivity[userId].activities[activityType] = 0;
      }
      this.todayActivity[userId].activities[activityType]++;
      this.todayActivity[userId].totalActivities++;
      this.todayActivity[userId].lastActivity = new Date();

      // Flush to Firebase periodically (every 5 minutes or when significant activity)
      const now = Date.now();
      const fiveMinutes = 5 * 60 * 1000;

      if (!this.lastFlush || (now - this.lastFlush) > fiveMinutes) {
        await this.flushActivities();
        this.lastFlush = now;
      }
    } catch (error) {
      console.error('Error tracking activity:', error);
    }
  }

  /**
   * Flush accumulated activities to Firestore
   */
  async flushActivities(): Promise<void> {
    if (Object.keys(this.todayActivity).length === 0) {
      return;
    }

    const promises: Promise<void>[] = [];

    for (const [userId, activityData] of Object.entries(this.todayActivity)) {
      const activityRef = doc(db, `users/${userId}/activityMetrics/${activityData.date}`);

      promises.push(
        (async (): Promise<void> => {
          try {
            // Get existing document
            const existingDoc = await getDoc(activityRef);

            if (existingDoc.exists()) {
              // Merge with existing data
              const existing = existingDoc.data();
              const mergedActivities: ActivityCounts = { ...existing.activities };

              Object.entries(activityData.activities).forEach(([type, count]) => {
                mergedActivities[type] = (mergedActivities[type] || 0) + count;
              });

              await setDoc(activityRef, {
                date: activityData.date,
                activities: mergedActivities,
                totalActivities: Object.values(mergedActivities).reduce((a, b) => a + b, 0),
                lastActivity: serverTimestamp(),
                updatedAt: serverTimestamp()
              });
            } else {
              // Create new document
              await setDoc(activityRef, {
                date: activityData.date,
                activities: activityData.activities,
                totalActivities: activityData.totalActivities,
                lastActivity: serverTimestamp(),
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp()
              });
            }
          } catch (error) {
            console.error(`Error flushing activities for user ${userId}:`, error);
          }
        })()
      );
    }

    await Promise.allSettled(promises);

    // Clear local cache after flush
    this.todayActivity = {};
  }

  /**
   * Force flush activities (useful on page unload)
   */
  async forceFlush(): Promise<void> {
    await this.flushActivities();
  }
}

// Create singleton instance
const activityTrackingService = new ActivityTrackingService();

// Flush activities before page unload
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    activityTrackingService.forceFlush();
  });

  // Also flush periodically
  setInterval(() => {
    activityTrackingService.flushActivities();
  }, 5 * 60 * 1000); // Every 5 minutes
}

export default activityTrackingService;
