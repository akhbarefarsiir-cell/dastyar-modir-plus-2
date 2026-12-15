"""Named queues (section 40) so worker processes can be scaled
independently per workload.
"""

PUBLISHING_QUEUE = "publishing"
MEDIA_QUEUE = "media_processing"
NOTIFICATIONS_QUEUE = "notifications"
