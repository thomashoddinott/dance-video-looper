Feature: Loop Finder
  A dancer finds the 8 count once, and the whole clip is cut into loops,
  so that nobody has to frame every loop by hand.

  Background:
    Given a clip 20 seconds long
    And the dancer walks on for the first 3 seconds
    And an 8 count lasts 4 seconds

  Scenario: Cut a clip into 8 counts
    When the dancer confirms the 8 count
    Then the clip is cut into these 8 counts:
      | 8 count | starts at | ends at |
      | 1       | 3         | 7       |
      | 2       | 7         | 11      |
      | 3       | 11        | 15      |
      | 4       | 15        | 19      |
    And no 8 count starts during the walk-on
    And the last 1 second of the clip is left out

  Scenario: Join two 8 counts into one loop
    Given the dancer confirms the 8 count
    When the dancer joins 8 counts 2 and 3
    Then there are 3 loops
    And one loop covers 8 counts 2 to 3

  Scenario Outline: A loop starts a little early and ends a little late
    Given the dancer confirms the 8 count
    When the dancer sets the wiggle to <wiggle>%
    Then the loop for 8 count 2 plays from <from> to <to> seconds
    And it leads in on "<lead-in>" and runs on to "<run-on>"

    Examples:
      | wiggle | from | to   | lead-in | run-on |
      | 25     | 6.5  | 11.5 | 8       | 1      |
      | 50     | 6    | 12   | 7 8     | 1 2    |
