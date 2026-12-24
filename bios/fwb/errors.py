"""Errors shared by the fwb modules."""


class BuildError(ValueError):
    """The requested image cannot be built, or an input is not what the builder expects."""
