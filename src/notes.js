// Method cards for the direct, time-indexed estimates in Radarline.
const labNotes = {
  plain: {
    title: 'Ground vector',
    lead: 'How far would the aircraft travel if it held its last reported ground speed and direction? This is the simplest forecast in Radarline.',
    equation: 'ΔE = v h sin χ     ΔN = v h cos χ',
    terms:
      'v is ground speed in m/s, h is seconds since the last fix and χ is ground track clockwise from true north. ΔE and ΔN are the local east and north displacements in metres.',
    steps: [
      {
        name: 'Read the velocity',
        body: 'Convert knots to metres per second by multiplying by 1,852 / 3,600. Ground track describes the direction of motion over the Earth. Wind can make it differ from the direction the nose points.',
      },
      {
        name: 'Project from the fix',
        body: 'Use the actual fix timestamp to compute h. At 300 kt an aircraft covers about 4.63 km in 30 seconds. An old report increases the distance the model must predict even if the poll just arrived.',
      },
      {
        name: 'Use a later observation',
        body: 'If the buffer supplies fixes before and after the displayed time, linearly interpolate between their positions. Halfway through the interval the estimate lies halfway along the chord between fixes.',
      },
    ],
    caveat:
      'Projection continues along the tangent as a turn begins. With both endpoints available, linear interpolation cuts across the inside of the bend.',
    tryIt:
      'Find a sharp turn with 30 s polling. Keep the cursor between two fixes and raise the buffer from 0 to 30 s. Watch which side of the curve the estimate falls on.',
  },
  imm: {
    title: 'Interacting multiple model filter',
    lead: 'Two Kalman filters follow competing explanations of the same positions. One assumes straight flight and the other allows a coordinated turn.',
    equation: 'x̂ = (1 − p) x̂ₛ + p x̂ₜ',
    terms:
      'p is the probability of turning. Each state estimate contains east and north position, east and north velocity, and turn rate in rad/s.',
    steps: [
      {
        name: 'Mix the motion models',
        body: 'Estimate velocity from the first two positions and start with a 10% turn probability. At each step a two-state Markov model uses elapsed time to mix the previous states and their uncertainties.',
      },
      {
        name: 'Predict and update',
        body: 'The turn model rotates velocity and uses an extended Kalman filter to propagate uncertainty through the nonlinear motion. Each new position updates both filters. A model gains probability when the observed position is more likely under its predicted uncertainty.',
      },
      {
        name: 'Smooth a known interval',
        body: 'When both endpoints are available, Radarline uses a separate four-state Rauch–Tung–Striebel (RTS) smoother. Its backward pass uses later reports to refine earlier positions. It compares straight flight, a steady turn and, when feasible, a turn confined to either half of the gap.',
      },
    ],
    caveat:
      'The forward filter treats σ² as the position measurement variance on each axis. A failed forecast falls back to the ground vector and a failed smoothing pass to linear interpolation.',
    tryIt:
      'Set the buffer to zero and use at least three distinct fixes. Increase σ and watch how the filter reacts to a turn when it places less trust in each measured position.',
  },
  predict: {
    title: 'Neural displacement forecast',
    lead: 'A small neural network learns how much an aircraft tends to deviate from a straight projection. It predicts a displacement from the last measured position.',
    equation: '(F, R) = v h (1 + s f, s r)',
    terms:
      'F and R are forward and rightward metres before the speed cap. v h is the straight-line distance, f and r are learned corrections, and s = min(0.4, 0.005 × (h + 5)) for h seconds ahead.',
    steps: [
      {
        name: 'Encode up to four fixes',
        body: 'Five speed and horizon inputs plus 16 features for each of three intervals give 53 inputs. They include changes in speed, wrapped track angles and lateral motion. Missing intervals are zero-filled.',
      },
      {
        name: 'Run the trained network',
        body: 'Two hidden layers with 56 and 32 tanh units feed two linear outputs. Radarline selects robust-32 below 15 s polling and mse-24 at 15 s or slower. The weights stay fixed throughout playback.',
      },
      {
        name: 'Mirror and project',
        body: 'Run the network on the original motion and a left–right reflection. Average the forward outputs and reverse the reflected lateral sign before averaging. Project the result on a sphere with an effective speed limit of 750 kt.',
      },
    ],
    caveat:
      'This predictor uses only fixes at or before the displayed time. Extra delay can deliver a late report, but a later point on the flight path never steers the forecast.',
    tryIt:
      'Keep the buffer at zero and compare 30 s, 10 s and 2 s polling on the same turn. Look at the age of the last distinct fix. Consecutive polls can return the same observation.',
  },
  buffer: {
    title: 'Neural reconstruction with RTS fallback',
    lead: 'With a real fix on either side of the displayed time, the task changes. The network estimates the shape of the path between two known positions.',
    equation: 'P(u) = H(u) + g (1 − u²)(a + b u + c u²)',
    terms:
      'u runs from −1 to +1 across the interval. H is the cubic Hermite curve, g is the correction gain and a, b and c are learned two-dimensional coefficients in metres.',
    steps: [
      {
        name: 'Fit the baseline curve',
        body: 'Build a local frame along and across the line joining the fixes. Their positions and measured velocities define a cubic Hermite curve. A gain of zero preserves this curve on eligible intervals.',
      },
      {
        name: 'Correct the interior',
        body: 'The Australian fine-tuned network uses 32 inputs from the endpoints and available neighbours. Two hidden layers of 48 and 32 units produce six coefficients. The factor 1 − u² keeps both measured endpoints fixed at every gain.',
      },
      {
        name: 'Check the reconstructed leg',
        body: 'The network accepts gaps of 15–135 s and checks velocities, geometry and implied speeds. Exact simple motions and unsuitable intervals pass to the RTS smoother. If that fails, Radarline interpolates linearly.',
      },
    ],
    caveat:
      'Without a later fix Radarline uses the forward IMM or ground vector. Short polling intervals can also favour RTS because the reconstruction network skips gaps under 15 seconds.',
    tryIt:
      'Use 30 s polling and enough delay to bracket a turn. Compare gain 0 with gain 1 midway between fixes. Both curves should still meet at each measured endpoint.',
  },
  hybrid: {
    title: 'Hybrid prediction and reconstruction',
    lead: 'The hybrid chooses a method for each displayed instant. A later report lets it reconstruct the bend. Until that report arrives, the forward network predicts the missing part.',
    equation: 'Use reconstruction if A₊ ≤ t + B',
    terms:
      't is displayed flight time, B is the buffer in seconds and A₊ is the arrival time of a fix measured after t. The earlier endpoint must also be available.',
    steps: [
      {
        name: 'Separate the two clocks',
        body: 'A poll at 60 s might deliver a fix measured at 58 s. To display flight time 45 s, a 15 s buffer makes that fix available. A 10 s buffer leaves it out.',
      },
      {
        name: 'Choose the estimator',
        body: 'If the reports bracket t, use the neural curve with RTS and linear fallbacks. Otherwise forecast from up to four measured fixes. Predictions never become observations for the next forecast.',
      },
      {
        name: 'Account for outages',
        body: 'If the last usable fix is older than the allowed forecast horizon, Radarline leaves a gap. Compare coverage with error because dropping difficult points can lower the error reported for the remaining estimates.',
      },
    ],
    caveat:
      'A buffer equal to the polling interval helps only when a fresh report arrives in time. A missed poll or repeated timestamp can keep the hybrid in prediction mode.',
    tryIt:
      'Set 30 s polling and compare buffers of 0, 15, 30 and 45 s at the same turn. Then skip a poll and find where the hybrid switches back to prediction.',
  },
};

export { labNotes };
