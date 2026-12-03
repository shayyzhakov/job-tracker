import type { NoteDto, NoteInput, NoteUpdate } from '@job-tracker/shared';
import { NotFoundError } from '../../errors.js';
import type { DynamoNotesRepository } from './notes.repository.js';

/**
 * Notes belong to an interview, so they don't fit the generic ChildService (keyed on application only).
 * The first note on a held interview also marks it debriefed (the flag is a cheap "has a debrief" marker).
 */
export class NotesService {
  constructor(private readonly repo: DynamoNotesRepository) {}

  async create(applicationId: string, interviewId: string, input: NoteInput): Promise<NoteDto> {
    const interview = await this.repo.findInterview(applicationId, interviewId);
    if (!interview) throw new NotFoundError('Interview', interviewId);
    const note = await this.repo.create(applicationId, interviewId, input.text);
    // A note on an interview that has already happened is how it went, so it counts as the debrief.
    // Notes before then are prep and leave the flag alone.
    const held = !interview.timeUnknown && Date.parse(interview.scheduledAt) <= Date.now();
    if (held && !interview.debriefedAt) await this.repo.markDebriefed(applicationId, interviewId);
    return note;
  }

  async update(
    applicationId: string,
    interviewId: string,
    id: string,
    patch: NoteUpdate,
  ): Promise<NoteDto> {
    const updated = await this.repo.update(applicationId, interviewId, id, patch.text);
    if (!updated) throw new NotFoundError('Note', id);
    return updated;
  }

  async remove(applicationId: string, interviewId: string, id: string): Promise<void> {
    if (!(await this.repo.delete(applicationId, interviewId, id))) {
      throw new NotFoundError('Note', id);
    }
  }
}
