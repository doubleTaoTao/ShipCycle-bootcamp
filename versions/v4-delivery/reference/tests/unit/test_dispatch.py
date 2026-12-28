from shipcycle.worker.dispatch import CLI_QUEUE_NAME, RUN_QUEUE_NAME, queue_name_for_runner


def test_cli_runners_use_the_windows_queue():
    assert queue_name_for_runner("code", "cli-dsh") == CLI_QUEUE_NAME
    assert queue_name_for_runner("code", "cli-codex") == CLI_QUEUE_NAME


def test_non_cli_runs_keep_the_default_queue():
    assert queue_name_for_runner("code", "harness") == RUN_QUEUE_NAME
    assert queue_name_for_runner("clarify", "cli-dsh") == RUN_QUEUE_NAME
