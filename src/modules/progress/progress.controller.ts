import { Controller, Get, Query, UseGuards } from '@nestjs/common';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthContext } from '../../common/types/auth.types';
import { ClerkAuthGuard } from '../../guards/clerk-auth.guard';
import { ProgressService } from './progress.service';
import type {
  ChartPoint,
  ProgressSummary,
  TimelineEntry,
  TrendRange,
} from './progress.service';

@Controller('progress')
@UseGuards(ClerkAuthGuard)
export class ProgressController {
  constructor(private readonly progressService: ProgressService) {}

  @Get()
  getSummary(@CurrentUser() auth: AuthContext): Promise<ProgressSummary> {
    return this.progressService.getSummary(auth.clerkId);
  }

  @Get('timeline')
  getTimeline(@CurrentUser() auth: AuthContext): Promise<TimelineEntry[]> {
    return this.progressService.getTimeline(auth.clerkId);
  }

  @Get('chart')
  getChart(
    @CurrentUser() auth: AuthContext,
    @Query('range') range?: TrendRange,
  ): Promise<{ range: TrendRange; points: ChartPoint[] }> {
    return this.progressService.getChart(auth.clerkId, range);
  }
}
