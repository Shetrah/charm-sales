import type { Profile } from './lib/data';
import WorkReportShared from './WorkReportShared';

export default function FullTimeWorkReport({ scope, profile }: { scope: string; profile: Profile }) {
  return (
    <WorkReportShared
      scope={scope}
      profile={profile}
      employmentType="full_time"
      title="Full-Time Sales Work Report"
      titleZh="全职销售工作汇报"
      eyebrow="SALES · ADMINISTRATOR FRAMEWORK · FULL-TIME"
    />
  );
}
