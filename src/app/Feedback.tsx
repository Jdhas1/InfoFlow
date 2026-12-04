import { FEEDBACK_URL } from "../config";
import { APP_VERSION } from "../version";

/** The "Send feedback" link in the footer (and on the error screen). */
export function FeedbackLink({ url = FEEDBACK_URL }: { url?: string }) {
  if (!url) {
    return (
      <span className="feedback-placeholder" data-testid="feedback-placeholder">
        Send feedback: <em>link coming soon</em>
      </span>
    );
  }
  return (
    <a className="feedback-link" href={url} target="_blank" rel="noopener noreferrer" data-testid="feedback-link" title={`Opens the feedback form in a new tab. Mention version ${APP_VERSION}.`}>
      Send feedback &#8599;
    </a>
  );
}
