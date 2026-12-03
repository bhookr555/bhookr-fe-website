import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { getRateLimitStats } from "@/lib/rate-limit";
import { isFirebaseAdminConfigured } from "@/lib/env";

/**
 * GET /api/health
 * System health check endpoint
 */
export async function GET() {
  const startTime = Date.now();

  try {
    // Check database health (Supabase holds all app data; Firebase is used for Auth only)
    const dbStart = Date.now();
    const { error: dbError } = await supabaseAdmin
      .from("app_metadata")
      .select("id", { head: true, count: "exact" });
    const databaseHealth = {
      healthy: !dbError,
      details: dbError ? { error: dbError.message } : { latencyMs: Date.now() - dbStart },
    };

    // Get rate limiting stats
    const rateLimitStats = getRateLimitStats();

    // Check environment configuration
    const envHealth = {
      firebaseAdminConfigured: isFirebaseAdminConfigured(),
      nodeEnv: process.env.NODE_ENV,
    };

    // Calculate overall health
    const isHealthy = databaseHealth.healthy;

    const health = {
      status: isHealthy ? "healthy" : "degraded",
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      responseTime: Date.now() - startTime,
      services: {
        database: {
          status: databaseHealth.healthy ? "healthy" : "unhealthy",
          details: databaseHealth.details,
        },
        rateLimit: {
          status: "healthy",
          activeRecords: rateLimitStats.totalRecords,
        },
        environment: {
          status: envHealth.firebaseAdminConfigured ? "healthy" : "degraded",
          details: envHealth,
        },
      },
      version: process.env.npm_package_version || "unknown",
    };

    return NextResponse.json(health, {
      status: isHealthy ? 200 : 503,
      headers: {
        "Cache-Control": "no-cache, no-store, must-revalidate",
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        status: "unhealthy",
        timestamp: new Date().toISOString(),
        error: error instanceof Error ? error.message : "Unknown error",
        responseTime: Date.now() - startTime,
      },
      {
        status: 503,
        headers: {
          "Cache-Control": "no-cache, no-store, must-revalidate",
        },
      }
    );
  }
}

