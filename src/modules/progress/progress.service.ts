import { BadRequestException, Injectable } from '@nestjs/common';

import { PrismaService } from '../../database/prisma.service';
import { UsersService } from '../users/users.service';

export type TrendRange = '7d' | '30d' | '90d' | '1y';
const RANGE_DAYS: Record<TrendRange, number> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
  '1y': 365,
};

export interface ProgressSummary {
  overall: {
    latestScore: number | null;
    averageScore: number | null;
    bestScore: number | null;
    totalScans: number;
    scoreChange: number;
  };
  weekly: { averageScore: number | null; scans: number };
  monthly: { averageScore: number | null; scans: number; improvement: number };
}

export interface TimelineEntry {
  scanId: string;
  date: Date;
  score: number;
}

export interface ChartPoint {
  date: Date;
  overallScore: number;
  acne: number;
  hydration: number;
  redness: number;
  pigmentation: number;
  texture: number;
  oiliness: number;
  pores: number;
  wrinkles: number;
  darkCircles: number;
}

// Minimal shapes of the query results assembleSummary consumes.
interface ScanScore {
  analysis: { overallScore: number } | null;
}
interface OverallAgg {
  _avg: { overallScore: number | null };
  _max: { overallScore: number | null };
  _count: { _all: number };
}
interface WeekAgg {
  _avg: { overallScore: number | null };
  _count: { _all: number };
}

@Injectable()
export class ProgressService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
  ) {}

  // docs/05 Progress Summary → Weekly / Monthly / Overall. docs/06 Step 7: trend math
  // is backend-computed. All aggregates are owner-scoped to the caller's completed scans.
  async getSummary(clerkId: string): Promise<ProgressSummary> {
    const userId = await this.users.getLocalUserId(clerkId);
    const completed = { userId, status: 'completed' as const, deletedAt: null };

    const [latestTwo, overallAgg, weekAgg, monthScans] = await Promise.all([
      this.prisma.skinScan.findMany({
        where: completed,
        orderBy: { scanDate: 'desc' },
        take: 2,
        include: { analysis: true },
      }),
      this.prisma.skinAnalysis.aggregate({
        where: { scan: completed },
        _avg: { overallScore: true },
        _max: { overallScore: true },
        _count: { _all: true },
      }),
      this.prisma.skinAnalysis.aggregate({
        where: { scan: { ...completed, scanDate: { gte: this.daysAgo(7) } } },
        _avg: { overallScore: true },
        _count: { _all: true },
      }),
      this.prisma.skinScan.findMany({
        where: { ...completed, scanDate: { gte: this.daysAgo(30) } },
        orderBy: { scanDate: 'asc' },
        include: { analysis: true },
      }),
    ]);

    return this.assembleSummary(latestTwo, overallAgg, weekAgg, monthScans);
  }

  private assembleSummary(
    latestTwo: ScanScore[],
    overallAgg: OverallAgg,
    weekAgg: WeekAgg,
    monthScans: ScanScore[],
  ): ProgressSummary {
    const latest = latestTwo[0]?.analysis?.overallScore ?? null;
    const previous = latestTwo[1]?.analysis?.overallScore ?? null;
    const monthScores = monthScans
      .map((m) => m.analysis?.overallScore)
      .filter((v): v is number => v !== undefined);

    return {
      overall: {
        latestScore: latest,
        averageScore: this.round(overallAgg._avg.overallScore),
        bestScore: overallAgg._max.overallScore ?? null,
        totalScans: overallAgg._count._all,
        scoreChange:
          latest !== null && previous !== null ? latest - previous : 0,
      },
      weekly: {
        averageScore: this.round(weekAgg._avg.overallScore),
        scans: weekAgg._count._all,
      },
      monthly: {
        averageScore: monthScores.length
          ? this.round(
              monthScores.reduce((s, v) => s + v, 0) / monthScores.length,
            )
          : null,
        scans: monthScans.length,
        improvement: monthScores.length
          ? monthScores[monthScores.length - 1] - monthScores[0]
          : 0,
      },
    };
  }

  async getTimeline(clerkId: string): Promise<TimelineEntry[]> {
    const userId = await this.users.getLocalUserId(clerkId);
    const scans = await this.prisma.skinScan.findMany({
      where: { userId, status: 'completed', deletedAt: null },
      orderBy: { scanDate: 'desc' },
      include: { analysis: { select: { overallScore: true } } },
    });
    return scans
      .filter((s) => s.analysis)
      .map((s) => ({
        scanId: s.id,
        date: s.scanDate,
        score: s.analysis!.overallScore,
      }));
  }

  async getChart(
    clerkId: string,
    range: TrendRange = '30d',
  ): Promise<{ range: TrendRange; points: ChartPoint[] }> {
    if (!(range in RANGE_DAYS)) {
      throw new BadRequestException('Invalid range (use 7d, 30d, 90d, 1y)');
    }
    const userId = await this.users.getLocalUserId(clerkId);
    const scans = await this.prisma.skinScan.findMany({
      where: {
        userId,
        status: 'completed',
        deletedAt: null,
        scanDate: { gte: this.daysAgo(RANGE_DAYS[range]) },
      },
      orderBy: { scanDate: 'asc' },
      include: { analysis: true },
    });

    const points: ChartPoint[] = scans
      .filter((s) => s.analysis)
      .map((s) => {
        const a = s.analysis!;
        return {
          date: s.scanDate,
          overallScore: a.overallScore,
          acne: a.acneScore,
          hydration: a.hydrationScore,
          redness: a.rednessScore,
          pigmentation: a.pigmentationScore,
          texture: a.textureScore,
          oiliness: a.oilinessScore,
          pores: a.poresScore,
          wrinkles: a.wrinkleScore,
          darkCircles: a.darkCircleScore,
        };
      });
    return { range, points };
  }

  private daysAgo(n: number): Date {
    return new Date(Date.now() - n * 24 * 60 * 60 * 1000);
  }

  private round(value: number | null): number | null {
    return value === null ? null : Math.round(value);
  }
}
