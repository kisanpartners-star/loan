module.exports = function bankPolicyEligibility(registrations, scores) {
  const scoreByRegistration = new Map(scores.map((score) => [String(score.registrationId), score]));
  return registrations
    .map((registration) => ({
      registration,
      eligibility: scoreByRegistration.get(String(registration._id)),
    }))
    .filter(({ eligibility }) => eligibility && eligibility.score >= 20);
};
