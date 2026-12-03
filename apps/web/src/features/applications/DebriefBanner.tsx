import { INTERVIEW_TYPE_LABELS, type InterviewDto } from '@job-tracker/shared';
import { Alert, Button, Group, Stack, Text, Textarea } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconMessageQuestion } from '@tabler/icons-react';
import { useState } from 'react';
import { useDebrief, useNoteMutations } from '../../api/hooks';
import { formatDateTime } from '../../lib/format';

/**
 * Shown on top of the application when a held interview has no "how it went" yet. Saving adds a
 * normal note to that interview (the server marks it debriefed); Skip just marks it debriefed.
 */
export function DebriefBanner({
  applicationId,
  interview,
}: {
  applicationId: string;
  interview: InterviewDto;
}) {
  const [text, setText] = useState('');
  const { create } = useNoteMutations(applicationId);
  const skip = useDebrief();
  const onError = (err: Error) =>
    notifications.show({ color: 'red', title: 'Could not save', message: err.message });

  return (
    <Alert
      color="yellow"
      variant="light"
      icon={<IconMessageQuestion size={18} />}
      title={`How did the ${INTERVIEW_TYPE_LABELS[interview.type].toLowerCase()} interview go?`}
      data-testid="debrief-banner"
    >
      <Stack gap="xs">
        <Text size="sm">
          {formatDateTime(interview.scheduledAt)}. Jot down questions asked and your impressions
          while you still remember.
        </Text>
        <Textarea
          aria-label="How it went"
          placeholder="Questions asked, what you learned, how it went…"
          autosize
          minRows={3}
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
        />
        <Group justify="flex-end">
          <Button
            variant="default"
            size="xs"
            loading={skip.isPending}
            onClick={() => skip.mutate({ applicationId, interviewId: interview.id }, { onError })}
          >
            Skip
          </Button>
          <Button
            size="xs"
            loading={create.isPending}
            disabled={text.trim() === ''}
            onClick={() => create.mutate({ interviewId: interview.id, text }, { onError })}
          >
            Save note
          </Button>
        </Group>
      </Stack>
    </Alert>
  );
}
